-- Twiggy Genie Migration 002: Persistent Conversation Authorization State Machine
-- Compatible with PostgreSQL 15+ and embedded PGlite.

ALTER TABLE chat_sessions
  ADD COLUMN IF NOT EXISTS auth_state TEXT NOT NULL DEFAULT 'IDLE'
    CHECK (auth_state IN (
      'IDLE',
      'BROWSING',
      'CART_EDITING',
      'PREVIEW_GENERATED',
      'AWAITING_USER_CONFIRMATION',
      'AWAITING_HIGH_VALUE_APPROVAL',
      'AWAITING_FINAL_HIGH_VALUE_CONFIRMATION',
      'ORDER_AUTHORIZED',
      'ORDER_PLACED',
      'CONFIRMATION_EXPIRED',
      'CONFIRMATION_INVALIDATED',
      'ORDER_CANCELLED'
    )),
  ADD COLUMN IF NOT EXISTS current_turn_number INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS preview_turn_number INTEGER,
  ADD COLUMN IF NOT EXISTS preview_presented_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS preview_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending_cart_version INTEGER,
  ADD COLUMN IF NOT EXISTS pending_total_paise INTEGER,
  ADD COLUMN IF NOT EXISTS hv_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hv_approval_token_enc TEXT;

CREATE INDEX IF NOT EXISTS idx_chat_sessions_auth_state
  ON chat_sessions (user_id, auth_state);
