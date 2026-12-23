import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type {
  CartView,
  GenieStreamEvent,
  OrderPreviewResult,
  OrderView,
  PublicUser,
  ToolTraceItem,
} from "@twiggy/shared";
import type { OrderAuthState } from "../state/state-machine.ts";
import { dispatchMcpTool } from "../tools/dispatcher.ts";
import { isToolAllowedForLlm } from "../tools/tool-allowlist.ts";
import { buildGenieSystemPrompt, compactToolResultForLlm } from "./prompts.ts";
import { buildLlmMessageArray } from "./context.ts";

export interface LlmConfig {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  enabled: boolean;
  timeoutMs: number;
  maxRetries: number;
  maxToolRounds: number;
}

export function getLlmConfig(): LlmConfig {
  const provider = (process.env.LLM_PROVIDER ?? "groq").trim().toLowerCase();
  const apiKey = (process.env.LLM_API_KEY ?? "").trim();
  const defaultModel =
    provider === "groq"
      ? "openai/gpt-oss-120b"
      : provider === "gemini"
        ? "gemini-2.5-flash"
        : "openai/gpt-4o-mini";
  const model = (process.env.LLM_MODEL ?? defaultModel).trim();
  const baseUrl = (process.env.LLM_BASE_URL ?? "").trim();
  const enabled = Boolean(apiKey) && provider !== "deterministic";
  return {
    provider,
    apiKey,
    model,
    baseUrl,
    enabled,
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 30_000),
    maxRetries: Number(process.env.LLM_MAX_RETRIES ?? 3),
    maxToolRounds: Number(process.env.LLM_MAX_TOOL_ROUNDS ?? 6),
  };
}

export interface LlmTurnResult {
  reply: string;
  cart: CartView | null;
  preview: OrderPreviewResult | null;
  order: OrderView | null;
  inputTokens: number | null;
  outputTokens: number | null;
  retries: number;
  rateLimitErrors: number;
  toolErrors: number;
  cartModified: boolean;
  browsed: boolean;
}

interface ChatCompletionResponse {
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

export type FetchFn = typeof fetch;

function resolveEndpoint(cfg: LlmConfig): string {
  if (cfg.baseUrl) return cfg.baseUrl;
  if (cfg.provider === "groq") return "https://api.groq.com/openai/v1/chat/completions";
  if (cfg.provider === "openrouter") return "https://openrouter.ai/api/v1/chat/completions";
  return "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
}

function parseRetryAfterMs(headerVal: string | null, attempt: number): number {
  if (headerVal) {
    const secs = Number(headerVal);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(12_000, Math.ceil(secs * 1000) + 250);
    }
  }
  return Math.min(10_000, 1500 * 2 ** attempt);
}

export async function runLlmAgentTurn(params: {
  cfg: LlmConfig;
  user: PublicUser;
  authState: OrderAuthState;
  priorHistory: Array<{ role: "user" | "assistant"; content: string }>;
  currentMessage: string;
  mcpClient: Client;
  traces: ToolTraceItem[];
  emit: (event: GenieStreamEvent) => void;
  fetchImpl?: FetchFn;
}): Promise<LlmTurnResult> {
  const { cfg, user, authState, priorHistory, currentMessage, mcpClient, traces, emit } = params;
  const doFetch = params.fetchImpl ?? fetch;

  // CRITICAL: Expose ONLY explicitly allowlisted tools to the LLM!
  // place_order, approve_high_value_order, and cancel_order are NEVER sent to the model.
  const allMcpTools = await mcpClient.listTools();
  const allowedTools = allMcpTools.tools.filter((t) => isToolAllowedForLlm(t.name));
  const openAiTools = allowedTools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description ?? "",
      parameters: t.inputSchema ?? { type: "object", properties: {} },
    },
  }));

  const systemPrompt = buildGenieSystemPrompt(user, authState);
  const messages = buildLlmMessageArray(systemPrompt, priorHistory, currentMessage);
  const endpoint = resolveEndpoint(cfg);

  let cart: CartView | null = null;
  let preview: OrderPreviewResult | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let retries = 0;
  let rateLimitErrors = 0;
  let toolErrors = 0;
  let cartModified = false;
  let browsed = false;
  let finalReply = "";

  for (let round = 0; round < cfg.maxToolRounds; round++) {
    let resp: Response | null = null;
    let lastError = "";

    for (let attempt = 0; attempt <= cfg.maxRetries; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), cfg.timeoutMs);
      try {
        resp = await doFetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cfg.model,
            messages,
            tools: openAiTools,
            tool_choice: "auto",
            temperature: 0.15,
            max_tokens: 700,
          }),
          signal: controller.signal,
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Network error calling LLM provider";
        if (attempt < cfg.maxRetries) {
          retries++;
          await new Promise((r) => setTimeout(r, parseRetryAfterMs(null, attempt)));
          continue;
        }
        throw new Error(`LLM request failed after retries: ${lastError}`);
      } finally {
        clearTimeout(timeout);
      }

      if (resp.status === 429) {
        rateLimitErrors++;
        if (attempt < cfg.maxRetries) {
          retries++;
          const waitMs = parseRetryAfterMs(resp.headers.get("retry-after"), attempt);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
      } else if (resp.status >= 500 && attempt < cfg.maxRetries) {
        retries++;
        await new Promise((r) => setTimeout(r, parseRetryAfterMs(null, attempt)));
        continue;
      }
      break;
    }

    if (!resp || !resp.ok) {
      const txt = resp ? await resp.text().catch(() => "") : lastError;
      throw new Error(`LLM provider returned ${resp?.status ?? 0}: ${txt.slice(0, 260)}`);
    }

    const json = (await resp.json()) as ChatCompletionResponse;
    if (json.usage?.prompt_tokens) inputTokens += json.usage.prompt_tokens;
    if (json.usage?.completion_tokens) outputTokens += json.usage.completion_tokens;

    const assistantMsg = json.choices?.[0]?.message;
    if (!assistantMsg) {
      finalReply = "I didn't receive a valid response from the assistant. Please try again.";
      break;
    }

    const toolCalls = assistantMsg.tool_calls ?? [];
    if (toolCalls.length === 0) {
      finalReply = assistantMsg.content?.trim() || "I checked your request, but no additional details were returned.";
      break;
    }

    messages.push(assistantMsg as Record<string, unknown>);
    for (const tc of toolCalls) {
      const fnName = tc.function?.name ?? "";
      const rawArgsStr = tc.function?.arguments ?? "{}";
      let parsedArgs: unknown;
      let parseFailed = false;
      try {
        parsedArgs = JSON.parse(rawArgsStr);
      } catch {
        parseFailed = true;
        parsedArgs = undefined;
      }

      if (parseFailed) {
        toolErrors++;
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify({
            ok: false,
            code: "VALIDATION_ERROR",
            message: `Malformed JSON arguments supplied for tool "${fnName}".`,
          }),
        });
        continue;
      }

      const res = await dispatchMcpTool({
        mcpClient,
        caller: "llm", // strictly enforces allowlist + Zod!
        toolName: fnName,
        label: `Calling ${fnName}`,
        rawArgs: parsedArgs,
        traces,
        emit,
      });

      if (res.isError) {
        toolErrors++;
      } else {
        if (fnName === "search_restaurants" || fnName === "get_menu") browsed = true;
        if (fnName === "add_to_cart" || fnName === "update_cart_item" || fnName === "remove_from_cart") {
          cartModified = true;
        }
        if (res.data.cart) {
          cart = res.data.cart as CartView;
          emit({ type: "cart_update", cart });
        }
        if (res.data.preview) {
          preview = res.data.preview as OrderPreviewResult;
          emit({ type: "preview", preview });
        }
      }

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: compactToolResultForLlm(fnName, res.data),
      });
    }
  }

  if (!finalReply) {
    finalReply = preview
      ? "I've prepared your order preview above. Please review the items and total, then reply explicitly to confirm."
      : "I finished checking the available options, but reached the tool-step limit. Please refine your request.";
  }

  return {
    reply: finalReply,
    cart,
    preview,
    order: null, // LLM path can NEVER place an order directly!
    inputTokens: inputTokens > 0 ? inputTokens : null,
    outputTokens: outputTokens > 0 ? outputTokens : null,
    retries,
    rateLimitErrors,
    toolErrors,
    cartModified,
    browsed,
  };
}
