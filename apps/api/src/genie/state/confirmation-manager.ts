import crypto from "node:crypto";
import type { TwiggyDatabase } from "@twiggy/db";
import type { OrderAuthState } from "./state-machine.ts";

export interface AuthSessionRow {
  id: string;
  user_id: string;
  title: string;
  pending_confirmation_id: string | null;
  last_restaurant_id: string | null;
  last_dish_id: string | null;
  context_json: Record<string, unknown> | string;
  auth_state: OrderAuthState;
  current_turn_number: number;
  preview_turn_number: number | null;
  preview_presented_at: Date | string | null;
  preview_expires_at: Date | string | null;
  pending_cart_version: number | null;
  pending_total_paise: number | null;
  hv_approved_at: Date | string | null;
  hv_approval_token_enc: string | null;
}

function getEncryptionKey(): Buffer {
  const secret = (process.env.AUTH_SECRET ?? process.env.EVAL_TOKEN_SECRET ?? "twiggy-dev-ephemeral-key").trim();
  return crypto.createHash("sha256").update(`twiggy-hv-enc:${secret}`).digest();
}

/**
 * Encrypts a short-lived high-value approval token with AES-256-GCM so it is
 * never stored in plaintext in chat_sessions, logs, or chat_messages.
 */
export function encryptApprovalToken(plainToken: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainToken, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptApprovalToken(payload: string): string | null {
  try {
    const parts = payload.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, ctB64] = parts as [string, string, string];
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const ct = Buffer.from(ctB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function parseSessionContext(raw: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw ?? {};
}

export async function clearPendingConfirmationState(
  db: TwiggyDatabase,
  sessionId: string,
  nextState: OrderAuthState,
): Promise<void> {
  await db.query(
    `UPDATE chat_sessions
     SET auth_state = $1,
         pending_confirmation_id = NULL,
         preview_turn_number = NULL,
         preview_presented_at = NULL,
         preview_expires_at = NULL,
         pending_cart_version = NULL,
         pending_total_paise = NULL,
         hv_approved_at = NULL,
         hv_approval_token_enc = NULL,
         updated_at = NOW()
     WHERE id = $2`,
    [nextState, sessionId],
  );
}

export async function recordPreviewGenerated(
  db: TwiggyDatabase,
  params: {
    sessionId: string;
    confirmationId: string;
    turnNumber: number;
    expiresAt: string;
    cartVersion: number;
    totalPaise: number;
  },
): Promise<void> {
  await db.query(
    `UPDATE chat_sessions
     SET auth_state = 'PREVIEW_GENERATED',
         pending_confirmation_id = $1,
         preview_turn_number = $2,
         preview_presented_at = NULL,
         preview_expires_at = $3,
         pending_cart_version = $4,
         pending_total_paise = $5,
         hv_approved_at = NULL,
         hv_approval_token_enc = NULL,
         updated_at = NOW()
     WHERE id = $6`,
    [
      params.confirmationId,
      params.turnNumber,
      params.expiresAt,
      params.cartVersion,
      params.totalPaise,
      params.sessionId,
    ],
  );
}

export async function markPreviewPresented(
  db: TwiggyDatabase,
  sessionId: string,
  requiresHighValueApproval: boolean,
): Promise<OrderAuthState> {
  const nextState: OrderAuthState = requiresHighValueApproval
    ? "AWAITING_HIGH_VALUE_APPROVAL"
    : "AWAITING_USER_CONFIRMATION";
  await db.query(
    `UPDATE chat_sessions
     SET auth_state = $1,
         preview_presented_at = NOW(),
         updated_at = NOW()
     WHERE id = $2`,
    [nextState, sessionId],
  );
  return nextState;
}

export async function recordHighValueFirstApproval(
  db: TwiggyDatabase,
  sessionId: string,
  turnNumber: number,
  rawApprovalToken: string,
): Promise<void> {
  const enc = encryptApprovalToken(rawApprovalToken);
  await db.query(
    `UPDATE chat_sessions
     SET auth_state = 'AWAITING_FINAL_HIGH_VALUE_CONFIRMATION',
         preview_turn_number = $1,
         preview_presented_at = NOW(),
         hv_approved_at = NOW(),
         hv_approval_token_enc = $2,
         updated_at = NOW()
     WHERE id = $3`,
    [turnNumber, enc, sessionId],
  );
}

export async function verifyPendingPreviewForUser(
  db: TwiggyDatabase,
  userId: string,
  session: AuthSessionRow,
  currentTurnNumber: number,
): Promise<
  | { ok: true; totalPaise: number; confirmationId: string; cartVersion: number | null; hvApprovalToken: string | null }
  | { ok: false; reason: string; nextState: OrderAuthState }
> {
  if (!session.pending_confirmation_id) {
    return {
      ok: false,
      reason: "There is no pending order preview in this session.",
      nextState: "IDLE",
    };
  }
  if (session.user_id !== userId) {
    return {
      ok: false,
      reason: "Pending confirmation does not belong to the authenticated user.",
      nextState: "CONFIRMATION_INVALIDATED",
    };
  }
  if (session.preview_turn_number === null || currentTurnNumber <= session.preview_turn_number) {
    return {
      ok: false,
      reason: "Order confirmation must occur in a separate user message after the preview was shown.",
      nextState: session.auth_state,
    };
  }
  if (!session.preview_presented_at) {
    return {
      ok: false,
      reason: "The order preview was not yet presented to the user.",
      nextState: session.auth_state,
    };
  }
  if (session.preview_expires_at && new Date(session.preview_expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      reason: "Your order preview has expired. Please request a fresh preview.",
      nextState: "CONFIRMATION_EXPIRED",
    };
  }

  // Verify underlying confirmation row in DB is still valid and unused
  const confHash = crypto.createHash("sha256").update(session.pending_confirmation_id.trim()).digest("hex");
  const confRes = await db.query<{
    user_id: string;
    cart_version: number;
    total_paise: number;
    used_at: Date | string | null;
    invalidated_at: Date | string | null;
    expires_at: Date | string;
  }>(
    `SELECT user_id, cart_version, total_paise, used_at, invalidated_at, expires_at
     FROM order_confirmations
     WHERE confirmation_hash = $1`,
    [confHash],
  );
  const conf = confRes.rows[0];
  if (!conf || conf.user_id !== userId) {
    return { ok: false, reason: "Pending confirmation is invalid.", nextState: "CONFIRMATION_INVALIDATED" };
  }
  if (conf.used_at) {
    return { ok: false, reason: "This confirmation has already been used.", nextState: "ORDER_PLACED" };
  }
  if (conf.invalidated_at) {
    return {
      ok: false,
      reason: "Your cart or profile changed after the preview was generated. Please preview again.",
      nextState: "CONFIRMATION_INVALIDATED",
    };
  }
  if (new Date(conf.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      reason: "This confirmation has expired. Please generate a new preview.",
      nextState: "CONFIRMATION_EXPIRED",
    };
  }

  // Verify live cart version still matches
  const cartRes = await db.query<{ version: number }>("SELECT version FROM carts WHERE user_id = $1", [userId]);
  const liveVersion = cartRes.rows[0]?.version ?? 0;
  if (liveVersion !== conf.cart_version) {
    return {
      ok: false,
      reason: "Your cart was modified after the preview was generated. Please preview again.",
      nextState: "CONFIRMATION_INVALIDATED",
    };
  }

  const hvApprovalToken = session.hv_approval_token_enc
    ? decryptApprovalToken(session.hv_approval_token_enc)
    : null;

  return {
    ok: true,
    totalPaise: conf.total_paise,
    confirmationId: session.pending_confirmation_id,
    cartVersion: conf.cart_version,
    hvApprovalToken,
  };
}
