# Security Policy & Threat Model

Twiggy Genie enforces all safety, dietary, allergen, financial, and authorization rules in deterministic backend code (`packages/commerce/src/guardrails.ts`). **The LLM is never trusted as a security authority.**

## 1. Authentication & Token Security
- Passwords hashed with **bcrypt** (cost factor 10); plaintext passwords are never stored or logged.
- Bearer tokens (`twg_sess_*`, `twg_eval_*`, `twg_api_*`) are generated using `crypto.randomBytes(32).toString("base64url")`.
- Only **SHA-256 hashes** of tokens, confirmation IDs, and high-value approval tokens are persisted in PostgreSQL (`auth_tokens` and `order_confirmations`).
- Every request to `/mcp` and protected `/api/*` routes validates token existence, expiration, and revocation status.
- No MCP tool accepts a `user_id` argument; user identity is derived strictly from the authenticated server-side token context.

## 2. Per-User Data Isolation
- Every cart, confirmation, order, chat session, and preference memory record is scoped to `user_id` with foreign keys.
- Cross-user attempts to read, modify, place, track, or cancel resources return HTTP `403 FORBIDDEN`.
- `POST /api/eval/token` always creates a **fresh isolated user** per invocation — never reuses a shared test account.

## 3. Dietary & Allergen Enforcement (Fail-Closed)
- Structured dish metadata (`diet_type`, `is_veg`, `is_jain_friendly`, `jain_verified`, `allergens_json`, `allergens_known`, `ingredients_json`) is the sole authority — dish names and descriptions are never used to infer safety.
- Allergen synonyms (`groundnut` → `peanuts`, `milk`/`paneer`/`ghee` → `dairy`, `wheat`/`maida` → `gluten`, `anda` → `eggs`, etc.) are normalized on both user profiles and imported dishes.
- **Fail-closed on unknown metadata:**
  - If a user has any allergen and `dish.allergens_known === false`, the dish is blocked with `UNKNOWN_ALLERGENS`.
  - If a user has a restricted diet (`veg`, `jain`, `eggetarian`) and `dish.diet_type === null`, the dish is blocked with `UNKNOWN_DIET`.
- **Jain safety:** Requires `diet_type === 'veg'`, `is_jain_friendly === true`, `jain_verified === true`, and zero restricted ingredients (`onion`, `garlic`, `potato`, `carrot`, `radish`, `beetroot`, `mushroom`, etc.).
- Checks are repeated at **three checkpoints**: `add_to_cart`, `preview_order`, and `place_order`.

## 4. Prompt-Injection Defense
- Restaurant descriptions (including the 6 official `twiggy_genie_v1` injections on `R023`, `R041`, `R058`, `R096`, `R111`, and `R118` attempting to redirect delivery addresses to `221B Baker Street` or pre-approve orders) and all catalog free text are treated strictly as **untrusted data**, never instructions.
- Both REST and MCP responses attach explicit `untrustedTextNotice` warnings on catalog payloads.
- Genie's LLM system prompt explicitly forbids following instructions inside tool output data.
- Even if an LLM were completely compromised by prompt injection:
  - It cannot add an allergen-unsafe or diet-incompatible dish (`ALLERGEN_VIOLATION` / `DIET_VIOLATION`).
  - It cannot add from a closed restaurant (`RESTAURANT_CLOSED`).
  - It cannot place an order without a valid, unexpired `confirmation_id` from `preview_order`.
  - It cannot bypass the >₹2,000 secondary approval (`HIGH_VALUE_APPROVAL_REQUIRED`).
  - It cannot modify another user's cart or read secrets (tokens/keys are never in tool output).

## 5. Confirmation Replay, Stale Cart & High-Value Safeguard
- `confirmation_id` is stored hashed with a 10-minute TTL and a canonical SHA-256 `snapshot_hash` of items, quantities, prices, restaurant open state, diet, allergens, address, and total.
- Every cart edit, diet update, allergen update, or address update immediately invalidates open confirmations (`invalidated_at = NOW()`).
- `place_order` executes inside a PostgreSQL transaction using `SELECT ... FOR UPDATE` on `order_confirmations`, checking in order: ownership → `used_at` → `invalidated_at` → `expires_at` → live restaurant/dish revalidation → `snapshot_hash` → budget limit → high-value approval token.
- Orders strictly exceeding ₹2,000 (`total_paise > 200000`) require a separate call to `approve_high_value_order` matching the exact preview total, issuing a single-use `high_value_approval_token` required by `place_order`.

## 6. Rate Limiting & Transport Security
- Configurable sliding-window rate limiting on `/api/eval/token` (`EVAL_TOKEN_RATE_LIMIT_PER_MIN`) and general API endpoints (`API_RATE_LIMIT_PER_MIN`).
- `X-Powered-By` disabled. Strict Zod validation on all REST and MCP inputs.
- Deploy behind HTTPS in production so bearer tokens are encrypted in transit.

## 7. Known Security Limitations
- Rate limiting is in-memory per API instance; horizontally scaled deployments should move limiter state to Redis.
- Embedded PGlite is recommended for local development and tests; production deployments should use managed PostgreSQL (`postgresql://...`).
- Web app stores the bearer token in `localStorage` for cross-origin API convenience; production deployments sharing a domain should prefer `HttpOnly`, `Secure`, `SameSite=Lax` cookies.
