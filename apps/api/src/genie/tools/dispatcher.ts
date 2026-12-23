import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { generateId } from "@twiggy/commerce";
import type { GenieStreamEvent, ToolTraceItem } from "@twiggy/shared";
import { isToolAllowedForLlm, TOOL_SCHEMAS } from "./tool-allowlist.ts";
import { redactTraceInput, summarizeToolSuccess, type McpParsedResponse } from "./trace.ts";

export type ToolCaller = "llm" | "application";

/**
 * Secure MCP tool dispatcher.
 *
 * - Enforces explicit tool allowlist when caller === "llm".
 * - Rejects unknown tools unconditionally.
 * - Strips any spoofed user_id / userId argument.
 * - Validates arguments strictly with shared Zod schemas before touching MCP.
 * - Emits redacted real MCP tool traces.
 */
export async function dispatchMcpTool(params: {
  mcpClient: Client;
  caller: ToolCaller;
  toolName: string;
  label: string;
  rawArgs: unknown;
  traces: ToolTraceItem[];
  emit: (event: GenieStreamEvent) => void;
}): Promise<{ isError: boolean; data: McpParsedResponse }> {
  const { mcpClient, caller, toolName, label, rawArgs, traces, emit } = params;
  const traceId = generateId("trc");
  const start = Date.now();

  const recordFailure = (code: string, message: string) => {
    const failTrace: ToolTraceItem = {
      id: traceId,
      tool: toolName,
      label,
      status: "failed",
      summary: `${code}: ${message}`,
      durationMs: Date.now() - start,
      errorCode: code,
    };
    traces.push(failTrace);
    emit({ type: "tool_start", trace: { ...failTrace, status: "running" } });
    emit({ type: "tool_end", trace: failTrace });
    return { isError: true, data: { ok: false, code, message } };
  };

  // 1. Known tool check
  const schema = TOOL_SCHEMAS[toolName];
  if (!schema) {
    return recordFailure("UNKNOWN_TOOL", `Tool "${toolName}" is not registered.`);
  }

  // 2. Authorization allowlist check (independent of LLM system prompt!)
  if (caller === "llm" && !isToolAllowedForLlm(toolName)) {
    return recordFailure(
      "TOOL_AUTHORIZATION_DENIED",
      `Tool "${toolName}" cannot be invoked directly by the LLM. Only explicit application-verified user confirmation can trigger it.`,
    );
  }

  // 3. Reject non-object args & never allow spoofed user_id fields
  if (rawArgs !== undefined && (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
    return recordFailure("VALIDATION_ERROR", `Arguments for "${toolName}" must be a JSON object.`);
  }
  const sanitizedInput: Record<string, unknown> = { ...((rawArgs as Record<string, unknown>) ?? {}) };
  if ("user_id" in sanitizedInput || "userId" in sanitizedInput) {
    return recordFailure("FORBIDDEN", "Tool arguments must never specify user_id.");
  }

  // 4. Strict Zod input validation
  const parsed = schema.safeParse(sanitizedInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return recordFailure(
      "VALIDATION_ERROR",
      `Invalid arguments for "${toolName}": ${firstIssue?.path.join(".") || "input"} ${firstIssue?.message ?? "failed validation"}`,
    );
  }

  const validArgs = parsed.data as Record<string, unknown>;
  const safePreview = redactTraceInput(validArgs);
  const startTrace: ToolTraceItem = {
    id: traceId,
    tool: toolName,
    label,
    status: "running",
    summary: `Running ${toolName}...`,
    inputPreview: safePreview,
  };
  traces.push(startTrace);
  emit({ type: "tool_start", trace: startTrace });

  try {
    const result = await mcpClient.callTool({ name: toolName, arguments: validArgs });
    const durationMs = Date.now() - start;
    const isError = Boolean(result.isError);
    let data: McpParsedResponse = {};
    if (result.structuredContent && typeof result.structuredContent === "object") {
      data = result.structuredContent as McpParsedResponse;
    } else if (Array.isArray(result.content) && result.content[0] && "text" in result.content[0]) {
      const rawText = String(result.content[0].text);
      try {
        data = JSON.parse(rawText) as McpParsedResponse;
      } catch {
        data = { ok: !isError, message: rawText };
      }
    }

    const doneTrace: ToolTraceItem = {
      id: traceId,
      tool: toolName,
      label,
      status: isError ? "failed" : "completed",
      summary: isError
        ? `${String(data.code ?? "ERROR")}: ${String(data.message ?? "Blocked by backend")}`
        : summarizeToolSuccess(toolName, data),
      durationMs,
      inputPreview: safePreview,
      ...(isError && data.code ? { errorCode: String(data.code) } : {}),
    };
    traces[traces.length - 1] = doneTrace;
    emit({ type: "tool_end", trace: doneTrace });
    return { isError, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "MCP transport call failed";
    const failTrace: ToolTraceItem = {
      id: traceId,
      tool: toolName,
      label,
      status: "failed",
      summary: msg,
      durationMs: Date.now() - start,
      inputPreview: safePreview,
      errorCode: "MCP_TRANSPORT_ERROR",
    };
    traces[traces.length - 1] = failTrace;
    emit({ type: "tool_end", trace: failTrace });
    return { isError: true, data: { ok: false, code: "MCP_TRANSPORT_ERROR", message: msg } };
  }
}
