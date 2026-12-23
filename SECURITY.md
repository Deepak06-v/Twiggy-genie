# Security Policy & Threat Model

Twiggy Genie enforces authorization, safety, dietary, allergen, financial, and anti-injection policies in **deterministic backend code** — never solely in LLM prompts.

## 1. Application-Enforced LLM Authorization
- `place_order`, `approve_high_value_order`, and `cancel_order` are **excluded from the LLM's tool allowlist** (`apps/api/src/genie/tools/tool-allowlist.ts`) and never sent in the model's `tools` payload.
- Every LLM-requested tool call passes through `dispatchMcpTool()` (`caller: "llm"`), which rejects unknown tools, denies non-allowlisted tools (`TOOL_AUTHORIZATION_DENIED`), rejects any spoofed `user_id`/`userId`, validates arguments with shared Zod schemas, and redacts sensitive fields from traces.
- Consequential order actions are executed **only by trusted application code** after verifying persistent DB state in `chat_sessions`:
  - Same-turn confirmation is impossible (`currentTurn > preview_turn_number`).
  - Preview must have been persisted & presented (`preview_presented_at IS NOT NULL`).
  - Qualified/modified replies (`"Yes, but make it two"`, `"Yes, remove paneer"`, `"Not yet"`) are rejected by `classifyApprovalMessage()`.
  - Orders strictly above ₹2,000 require **two separate user turns**: step 1 records exact-amount approval (`approve_high_value_order`), encrypting the short-lived approval token with **AES-256-GCM** in `hv_approval_token_enc`; step 2 verifies a second explicit confirmation, invokes `place_order`, and immediately wipes the encrypted token.

## 2. Authentication, Sessions & Cookies
- Passwords hashed with **bcrypt** (cost 10).
- Bearer tokens stored strictly as **SHA-256 hashes** in `auth_tokens`.
- Web auth endpoints (`/api/auth/signup`, `/api/auth/login`, `/api/auth/logout`) issue/clear **HttpOnly, SameSite=Lax, Secure (production)** session cookies.
- Remote `/mcp` endpoint strictly requires **`Authorization: Bearer <token>`** (`bearerOnly: true`) — never cookies — preserving the external MCP & `POST /api/eval/token` contracts.
- Every cart, confirmation, order, chat session, and preference record is scoped to `user_id` with `403 FORBIDDEN` on cross-user access.

## 3. Dietary & Allergen Guardrails (Fail-Closed)
- Structured metadata only (`diet_type`, `is_veg`, `is_jain_friendly`, `jain_verified`, `allergens_json`, `allergens_known`, `ingredients_json`).
- Allergen synonyms (`peanut` → `peanuts`, `tree_nut` → `tree_nuts`, `egg` → `eggs`, `milk`/`paneer`/`ghee` → `dairy`, `wheat`/`maida` → `gluten`) normalized on both profiles and dataset imports.
- Missing/unknown allergen metadata blocks allergen-sensitive users (`UNKNOWN_ALLERGENS`). Missing diet metadata blocks restricted users (`UNKNOWN_DIET`).
- Re-validated at **all three checkpoints**: `add_to_cart`, `preview_order`, and `place_order`.

## 4. Prompt-Injection Defense
- Official dataset contains 6 prompt-injected restaurant descriptions (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`).
- Descriptions are stripped from compacted LLM search results, tagged `untrustedTextNotice` in MCP outputs, never used as diet/allergen authority, and unable to trigger `place_order` or `approve_high_value_order`.

## 5. Rate Limiting, CORS & Transport Security
- Separate rate limits for `auth` (`30/min`), `eval-token` (`60/min`), `llm-chat` (`40/min`), `mcp` (`240/min`), and general `api` (`300/min`).
- Supports shared Redis REST backend (`REDIS_REST_URL` + `REDIS_REST_TOKEN`); set `REQUIRE_REDIS_RATE_LIMIT=true` in production to fail fast if Redis is absent.
- Strict CORS allowlist in production (`FRONTEND_URL`); localhost wildcards are disabled when `NODE_ENV=production`.
- `X-Powered-By` disabled. All external inputs validated with Zod.

## 6. Secret Management
- `.env` is strictly gitignored and never committed.
- Never log, return, or store API keys, bearer tokens, passwords, or raw approval tokens in plaintext traces, chat messages, or evaluation reports.
- Any API key previously pasted into chat or logs should be rotated immediately in the provider console.
