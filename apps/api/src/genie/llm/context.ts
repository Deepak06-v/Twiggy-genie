import type { TwiggyDatabase } from "@twiggy/db";

export interface ConversationMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Loads prior conversation messages EXCLUDING the current persisted user message ID
 * so the current user prompt is NEVER duplicated in the LLM context window.
 */
export async function loadPriorConversationHistory(
  db: TwiggyDatabase,
  sessionId: string,
  excludeMessageId: string,
  limit = 10,
): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
  const res = await db.query<{ role: "user" | "assistant" | "system"; content: string }>(
    `SELECT role, content
     FROM chat_messages
     WHERE session_id = $1
       AND id <> $2
       AND role IN ('user', 'assistant')
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [sessionId, excludeMessageId, limit],
  );
  return [...res.rows].reverse().filter(
    (r): r is { role: "user" | "assistant"; content: string } =>
      (r.role === "user" || r.role === "assistant") && Boolean(r.content?.trim()),
  );
}

export function buildLlmMessageArray(
  systemPrompt: string,
  priorHistory: Array<{ role: "user" | "assistant"; content: string }>,
  currentUserMessage: string,
): Array<Record<string, unknown>> {
  return [
    { role: "system", content: systemPrompt },
    ...priorHistory.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: currentUserMessage },
  ];
}
