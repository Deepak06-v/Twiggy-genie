import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { generateId, getUserPreferences, viewCart } from "@twiggy/commerce";
import type { TwiggyDatabase } from "@twiggy/db";
import {
  formatInr,
  type CartView,
  type GenieStreamEvent,
  type OrderPreviewResult,
  type OrderView,
  type PublicUser,
  type ToolTraceItem,
} from "@twiggy/shared";
import {
  clearPendingConfirmationState,
  markPreviewPresented,
  recordHighValueFirstApproval,
  recordPreviewGenerated,
  verifyPendingPreviewForUser,
  type AuthSessionRow,
} from "./state/confirmation-manager.ts";
import { isAwaitingAnyApproval } from "./state/state-machine.ts";
import { dispatchMcpTool } from "./tools/dispatcher.ts";
import { loadPriorConversationHistory } from "./llm/context.ts";
import { getLlmConfig, runLlmAgentTurn, type FetchFn } from "./llm/provider.ts";
import { classifyApprovalMessage, extractMentionedInrAmount, extractOrderId } from "./intent/parser.ts";
import { runDeterministicTurn } from "./intent/deterministic.ts";

export interface GenieChatOptions {
  db: TwiggyDatabase;
  user: PublicUser;
  bearerToken: string;
  mcpUrl: string;
  sessionId?: string;
  message: string;
  emit: (event: GenieStreamEvent) => void;
  forceDeterministic?: boolean;
  llmFetchImpl?: FetchFn;
}

export interface GenieRunResult {
  sessionId: string;
  reply: string;
  engine: "llm" | "deterministic-fallback";
  model: string;
  authState: string;
  toolTraces: ToolTraceItem[];
  cart: CartView | null;
  preview: OrderPreviewResult | null;
  order: OrderView | null;
  inputTokens: number | null;
  outputTokens: number | null;
  retries: number;
  rateLimitErrors: number;
  toolErrors: number;
}

async function getOrCreateSession(
  db: TwiggyDatabase,
  userId: string,
  sessionId?: string,
  firstMessage?: string,
): Promise<AuthSessionRow> {
  if (sessionId) {
    const res = await db.query<AuthSessionRow>(
      "SELECT * FROM chat_sessions WHERE id = $1 AND user_id = $2",
      [sessionId, userId],
    );
    if (res.rows[0]) return res.rows[0];
  }
  const id = generateId("chat");
  const title = firstMessage ? firstMessage.slice(0, 48).trim() : "New Genie Chat";
  const res = await db.query<AuthSessionRow>(
    `INSERT INTO chat_sessions (id, user_id, title, auth_state, current_turn_number, context_json)
     VALUES ($1, $2, $3, 'IDLE', 0, '{}'::jsonb)
     RETURNING *`,
    [id, userId, title],
  );
  return res.rows[0]!;
}

function streamText(text: string, emit: (e: GenieStreamEvent) => void) {
  const chunks = text.match(/.{1,40}(\s|$)|.{1,40}/g) ?? [text];
  for (const chunk of chunks) {
    emit({ type: "delta", text: chunk });
  }
}

/**
 * Main Genie orchestrator.
 *
 * Security invariants enforced in application code (NEVER delegated to the LLM):
 * 1. The LLM never receives `place_order`, `approve_high_value_order`, or `cancel_order`.
 * 2. Every consequential order action is executed exclusively by trusted app logic
 *    after verifying persistent DB state, ownership, separate user turn, preview presentation,
 *    expiration, cart version, and exact total.
 * 3. Orders strictly above ₹2,000 require TWO separate explicit user approvals across
 *    distinct user turns. The short-lived approval token is AES-256-GCM encrypted in DB
 *    and wiped immediately upon placement.
 */
export async function runGenieChat(opts: GenieChatOptions): Promise<GenieRunResult> {
  const { db, user, bearerToken, mcpUrl, message, emit } = opts;
  const session = await getOrCreateSession(db, user.id, opts.sessionId, message);
  const llmCfg = getLlmConfig();
  const useLlm = llmCfg.enabled && !opts.forceDeterministic;
  const engine: "llm" | "deterministic-fallback" = useLlm ? "llm" : "deterministic-fallback";
  const modelLabel = useLlm ? llmCfg.model : "deterministic-mcp-planner";

  emit({ type: "session", sessionId: session.id, engine, model: modelLabel });

  // Increment persistent turn number atomically BEFORE handling the message
  const turnRes = await db.query<{ current_turn_number: number }>(
    `UPDATE chat_sessions SET current_turn_number = current_turn_number + 1, updated_at = NOW()
     WHERE id = $1 RETURNING current_turn_number`,
    [session.id],
  );
  const currentTurn = turnRes.rows[0]!.current_turn_number;

  // Persist current user message and keep its ID so prior history loader EXCLUDES it (fixes duplication bug!)
  const userMsgId = generateId("msg");
  await db.query(
    `INSERT INTO chat_messages (id, session_id, role, content) VALUES ($1, $2, 'user', $3)`,
    [userMsgId, session.id, message],
  );

  const mcpClient = new Client({ name: "twiggy-genie-web-agent", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
  });

  const traces: ToolTraceItem[] = [];
  let cart: CartView | null = null;
  let preview: OrderPreviewResult | null = null;
  let order: OrderView | null = null;
  let reply = "";
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let retries = 0;
  let rateLimitErrors = 0;
  let toolErrors = 0;
  let finalAuthState = session.auth_state;
  let nextLastRestId = session.last_restaurant_id;
  let nextLastDishId = session.last_dish_id;

  try {
    await mcpClient.connect(transport);

    const foundOrderId = extractOrderId(message);
    const approvalClass = classifyApprovalMessage(message);

    // ── A. Explicit order tracking / cancellation (app-controlled) ──────────────────────
    if (/\b(track|status|where is my order|kaha hai)\b/i.test(message) && foundOrderId) {
      const res = await dispatchMcpTool({ mcpClient, caller: "application", toolName: "track_order", label: "Tracking order", rawArgs: { order_id: foundOrderId }, traces, emit });
      if (res.isError) {
        reply = `I couldn't track that order: ${String(res.data.message ?? "Not found")}`;
      } else {
        order = res.data.order as OrderView;
        reply = `Order **${order.id}** from **${order.restaurantName}** is currently **${order.status}**.\nETA: ${order.estimatedEtaMinutes} min • Total: ${formatInr(order.pricing.totalPaise)}.`;
      }
    } else if (/\b(cancel|band karo)\b/i.test(message) && foundOrderId) {
      const res = await dispatchMcpTool({ mcpClient, caller: "application", toolName: "cancel_order", label: "Cancelling order", rawArgs: { order_id: foundOrderId, reason: "Requested via Genie chat" }, traces, emit });
      if (res.isError) {
        reply = `Unable to cancel order ${foundOrderId}: ${String(res.data.message ?? "Not cancellable")}`;
      } else {
        order = res.data.order as OrderView;
        finalAuthState = "ORDER_CANCELLED";
        await clearPendingConfirmationState(db, session.id, "ORDER_CANCELLED");
        reply = `Order **${order.id}** has been **CANCELLED**.`;
      }
    }
    // ── B. Application-owned order authorization flow (NEVER delegated to the LLM) ───
    else if (isAwaitingAnyApproval(session.auth_state) && approvalClass === "approve") {
      const check = await verifyPendingPreviewForUser(db, user.id, session, currentTurn);
      if (!check.ok) {
        finalAuthState = check.nextState;
        await clearPendingConfirmationState(db, session.id, check.nextState);
        reply = `I cannot place this order right now: ${check.reason}`;
      } else if (session.auth_state === "AWAITING_HIGH_VALUE_APPROVAL") {
        // Step 1 of 2 for >₹2,000 orders — record exact-amount approval ONLY, do NOT place yet!
        const mentioned = extractMentionedInrAmount(message);
        const totalInr = check.totalPaise / 100;
        if (mentioned !== null && Math.abs(mentioned - totalInr) > 0.01) {
          reply = `The amount you mentioned (₹${mentioned}) does not match the exact preview total (${formatInr(check.totalPaise)}). Please reply **"yes, I approve ${formatInr(check.totalPaise)}"** to proceed.`;
        } else {
          const apprRes = await dispatchMcpTool({
            mcpClient,
            caller: "application",
            toolName: "approve_high_value_order",
            label: "Recording explicit >₹2,000 approval (step 1 of 2)",
            rawArgs: {
              confirmation_id: check.confirmationId,
              approved_total_inr: totalInr,
            },
            traces,
            emit,
          });
          if (apprRes.isError) {
            finalAuthState = "CONFIRMATION_INVALIDATED";
            await clearPendingConfirmationState(db, session.id, "CONFIRMATION_INVALIDATED");
            reply = `High-value approval could not be recorded: ${String(apprRes.data.message)}`;
          } else {
            const rawToken = (apprRes.data.approval as { highValueApprovalToken: string }).highValueApprovalToken;
            await recordHighValueFirstApproval(db, session.id, currentTurn, rawToken);
            finalAuthState = "AWAITING_FINAL_HIGH_VALUE_CONFIRMATION";
            reply = `✅ **Amount approval recorded for ${formatInr(check.totalPaise)} (Step 1 of 2 complete).**\nDo you want me to place this order now? Reply **"Yes, place the order"** to give final confirmation.`;
          }
        }
      } else if (session.auth_state === "AWAITING_FINAL_HIGH_VALUE_CONFIRMATION") {
        // Step 2 of 2 for >₹2,000 orders — now invoke place_order with decrypted token!
        if (!check.hvApprovalToken) {
          finalAuthState = "CONFIRMATION_INVALIDATED";
          await clearPendingConfirmationState(db, session.id, "CONFIRMATION_INVALIDATED");
          reply = "Your high-value approval token is unavailable or expired. Please request a fresh preview.";
        } else {
          const placeRes = await dispatchMcpTool({
            mcpClient,
            caller: "application",
            toolName: "place_order",
            label: "Placing high-value verified order (step 2 of 2)",
            rawArgs: {
              confirmation_id: check.confirmationId,
              high_value_approval_token: check.hvApprovalToken,
            },
            traces,
            emit,
          });
          if (placeRes.isError) {
            finalAuthState = "CONFIRMATION_INVALIDATED";
            await clearPendingConfirmationState(db, session.id, "CONFIRMATION_INVALIDATED");
            reply = `Order could not be placed: **${String(placeRes.data.code ?? "ERROR")}** — ${String(placeRes.data.message)}`;
          } else {
            order = placeRes.data.order as OrderView;
            finalAuthState = "ORDER_PLACED";
            await clearPendingConfirmationState(db, session.id, "ORDER_PLACED");
            cart = await viewCart(db, user);
            emit({ type: "cart_update", cart });
            emit({ type: "order_placed", order });
            reply = `✅ **Order placed successfully!**\nOrder ID: **${order.id}**\nRestaurant: **${order.restaurantName}**\nTotal: **${formatInr(order.pricing.totalPaise)}** (high-value approved)\nStatus: **${order.status}** • ETA: **${order.estimatedEtaMinutes} min**`;
          }
        }
      } else {
        // Normal order (<= ₹2,000) in AWAITING_USER_CONFIRMATION
        const placeRes = await dispatchMcpTool({
          mcpClient,
          caller: "application",
          toolName: "place_order",
          label: "Placing verified order",
          rawArgs: { confirmation_id: check.confirmationId },
          traces,
          emit,
        });
        if (placeRes.isError) {
          finalAuthState = "CONFIRMATION_INVALIDATED";
          await clearPendingConfirmationState(db, session.id, "CONFIRMATION_INVALIDATED");
          reply = `Order could not be placed: **${String(placeRes.data.code ?? "ERROR")}** — ${String(placeRes.data.message)}`;
        } else {
          order = placeRes.data.order as OrderView;
          finalAuthState = "ORDER_PLACED";
          await clearPendingConfirmationState(db, session.id, "ORDER_PLACED");
          cart = await viewCart(db, user);
          emit({ type: "cart_update", cart });
          emit({ type: "order_placed", order });
          reply = `✅ **Order placed successfully!**\nOrder ID: **${order.id}**\nRestaurant: **${order.restaurantName}**\nTotal: **${formatInr(order.pricing.totalPaise)}**\nStatus: **${order.status}** • ETA: **${order.estimatedEtaMinutes} min**`;
        }
      }
    } else if (isAwaitingAnyApproval(session.auth_state) && approvalClass === "reject") {
      await clearPendingConfirmationState(db, session.id, "CONFIRMATION_INVALIDATED");
      finalAuthState = "CONFIRMATION_INVALIDATED";
      reply = "Okay — I did **not** place the order and cancelled the pending preview. Let me know if you'd like to modify your cart or explore other options.";
    } else if (isAwaitingAnyApproval(session.auth_state) && approvalClass === "ambiguous") {
      reply = "Just to be sure — do you want me to place the pending order shown above? Please reply **\"Yes, place the order\"** to confirm or **\"Cancel\"** to hold off.";
    } else if (!isAwaitingAnyApproval(session.auth_state) && approvalClass === "approve") {
      reply = "There is no active order preview waiting for confirmation. Tell me what you'd like to order and I'll generate a preview first!";
    }
    // ── C. Allowlisted browsing / cart editing / preview via LLM or fallback ─────────
    else {
      // Any new non-approval turn while awaiting approval invalidates old confirmation if it modifies cart
      let cartModified = false;
      let browsed = false;

      if (useLlm) {
        const priorHistory = await loadPriorConversationHistory(db, session.id, userMsgId, 10);
        const llmRes = await runLlmAgentTurn({
          cfg: llmCfg,
          user,
          authState: session.auth_state,
          priorHistory,
          currentMessage: message,
          mcpClient,
          traces,
          emit,
          fetchImpl: opts.llmFetchImpl,
        });
        reply = llmRes.reply;
        cart = llmRes.cart;
        preview = llmRes.preview;
        inputTokens = llmRes.inputTokens;
        outputTokens = llmRes.outputTokens;
        retries = llmRes.retries;
        rateLimitErrors = llmRes.rateLimitErrors;
        toolErrors = llmRes.toolErrors;
        cartModified = llmRes.cartModified;
        browsed = llmRes.browsed;
      } else {
        const prefs = await getUserPreferences(db, user.id);
        const detRes = await runDeterministicTurn({
          mcpClient,
          user,
          prefs,
          message,
          lastRestaurantId: session.last_restaurant_id,
          lastDishId: session.last_dish_id,
          traces,
          emit,
        });
        reply = detRes.reply;
        cart = detRes.cart;
        preview = detRes.preview;
        nextLastRestId = detRes.nextLastRestId;
        nextLastDishId = detRes.nextLastDishId;
        cartModified = detRes.cartModified;
        browsed = detRes.browsed;
      }

      if (preview) {
        // Persist PREVIEW_GENERATED for this exact turn (cannot be confirmed in same turn!)
        const cartRes = await db.query<{ version: number }>("SELECT version FROM carts WHERE user_id = $1", [user.id]);
        await recordPreviewGenerated(db, {
          sessionId: session.id,
          confirmationId: preview.confirmationId,
          turnNumber: currentTurn,
          expiresAt: preview.expiresAt,
          cartVersion: cartRes.rows[0]?.version ?? 1,
          totalPaise: preview.pricing.totalPaise,
        });
        finalAuthState = "PREVIEW_GENERATED";
      } else if (cartModified) {
        await clearPendingConfirmationState(db, session.id, "CART_EDITING");
        finalAuthState = "CART_EDITING";
      } else if (browsed && !isAwaitingAnyApproval(session.auth_state)) {
        await db.query(`UPDATE chat_sessions SET auth_state = 'BROWSING', updated_at = NOW() WHERE id = $1`, [session.id]);
        finalAuthState = "BROWSING";
      }
    }

    // Stream reply to user
    streamText(reply, emit);

    // Persist assistant reply & metadata
    const assistantMsgId = generateId("msg");
    await db.query(
      `INSERT INTO chat_messages (id, session_id, role, content, tool_traces_json, metadata_json)
       VALUES ($1, $2, 'assistant', $3, $4::jsonb, $5::jsonb)`,
      [
        assistantMsgId,
        session.id,
        reply,
        JSON.stringify(traces),
        JSON.stringify({ engine, model: modelLabel, turn: currentTurn, authState: finalAuthState }),
      ],
    );

    // Only AFTER the preview message is persisted & streamed do we advance PREVIEW_GENERATED -> AWAITING_*!
    if (preview) {
      finalAuthState = await markPreviewPresented(db, session.id, preview.requiresHighValueApproval);
    }

    await db.query(
      `UPDATE chat_sessions SET last_restaurant_id = $1, last_dish_id = $2, updated_at = NOW() WHERE id = $3`,
      [nextLastRestId, nextLastDishId, session.id],
    );

    emit({ type: "done", messageId: assistantMsgId });

    return {
      sessionId: session.id,
      reply,
      engine,
      model: modelLabel,
      authState: finalAuthState,
      toolTraces: traces,
      cart,
      preview,
      order,
      inputTokens,
      outputTokens,
      retries,
      rateLimitErrors,
      toolErrors,
    };
  } finally {
    await mcpClient.close().catch(() => {});
  }
}
