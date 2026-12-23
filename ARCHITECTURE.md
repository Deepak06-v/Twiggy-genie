# Twiggy Genie — System Architecture

Twiggy Genie runs exclusively on the official **`twiggy_genie_v1`** dataset (`120` restaurants `R001`–`R120`, `3,000` dishes `D0001`–`D3000`, `40` official intents across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai).

**Core Architectural Principle:** *The LLM may understand the user, recommend food, and request allowlisted tools. It never possesses the authority to approve its own actions or place an order.*

## 1. Genie LLM → Tool Allowlist → Dispatcher → MCP

```mermaid
flowchart LR
  User["User Message"] --> Orch["runGenieChat()\n(apps/api/src/genie/agent.ts)"]
  Orch --> AuthCheck{"Persistent Auth State\n& Approval Classifier"}

  AuthCheck -->|"clean approve\n(separate turn)"| AppOnly["Application-Only Path\n(approve_high_value_order / place_order)"]
  AuthCheck -->|"browse / edit / preview"| LLM["LLM Provider\n(Groq openai/gpt-oss-120b)"]

  LLM -->|"allowlisted tool call only"| Dispatch["Secure Tool Dispatcher\n(allowlist + Zod + no user_id)"]
  Dispatch -->|"Streamable HTTP\nBearer Auth"| MCP["Remote MCP Server\n/mcp (11 tools)"]
  AppOnly -->|"Streamable HTTP\nBearer Auth"| MCP

  MCP --> Commerce["@twiggy/commerce\n(Guardrails, Pricing, ETA, Orders)"]
  Commerce --> DB[("PostgreSQL\n(pg / PGlite)")]

  Ext["External MCP Clients\n(Claude / Cursor / Inspector)"] -->|"All 11 MCP Tools\nBearer Auth"| MCP
```

## 2. Persistent Conversation Authorization State Machine

Persisted on `chat_sessions` (Migration `002_authorization_state.sql`):

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> BROWSING
  BROWSING --> CART_EDITING
  CART_EDITING --> PREVIEW_GENERATED
  PREVIEW_GENERATED --> AWAITING_USER_CONFIRMATION: reply rendered (total <= 2000)
  PREVIEW_GENERATED --> AWAITING_HIGH_VALUE_APPROVAL: reply rendered (total > 2000)

  AWAITING_USER_CONFIRMATION --> ORDER_AUTHORIZED: clean approve in next turn
  ORDER_AUTHORIZED --> ORDER_PLACED: atomic place_order TX

  AWAITING_HIGH_VALUE_APPROVAL --> AWAITING_FINAL_HIGH_VALUE_CONFIRMATION: step 1 exact amount approved (token AES-256-GCM encrypted)
  AWAITING_FINAL_HIGH_VALUE_CONFIRMATION --> ORDER_AUTHORIZED: step 2 clean approve in separate turn

  AWAITING_USER_CONFIRMATION --> CONFIRMATION_INVALIDATED: cart/profile edit or reject
  AWAITING_USER_CONFIRMATION --> CONFIRMATION_EXPIRED: TTL exceeded
  AWAITING_HIGH_VALUE_APPROVAL --> CONFIRMATION_INVALIDATED: cart/profile edit or reject
  ORDER_PLACED --> ORDER_CANCELLED: cancel_order (PLACED/ACCEPTED only)
```

## 3. Tool Allowlist Boundary

| Tool | Exposed to Genie LLM? | Exposed on public `/mcp`? | Execution Authority |
|---|---:|---:|---|
| `search_restaurants` | Yes | Yes | Allowlisted LLM + External |
| `get_menu` | Yes | Yes | Allowlisted LLM + External |
| `add_to_cart` | Yes | Yes | Allowlisted LLM + External |
| `view_cart` | Yes | Yes | Allowlisted LLM + External |
| `update_cart_item` | Yes | Yes | Allowlisted LLM + External |
| `remove_from_cart` | Yes | Yes | Allowlisted LLM + External |
| `preview_order` | Yes | Yes | Allowlisted LLM + External |
| `track_order` | Yes | Yes | Allowlisted LLM + External |
| `place_order` | **NO** | Yes | App-only (after separate-turn consent) |
| `approve_high_value_order` | **NO** | Yes | App-only (step 1 of 2 for `> ₹2,000`) |
| `cancel_order` | **NO** | Yes | App-only (explicit order cancel request) |

## 4. Genie Module Layout

```text
apps/api/src/genie/
├── agent.ts                      # Thin orchestrator exporting runGenieChat()
├── tools/
│   ├── tool-allowlist.ts         # Explicit LLM allowlist + Zod schema map
│   ├── dispatcher.ts             # Allowlist, user_id rejection, Zod validation, MCP dispatch
│   └── trace.ts                  # Redacted tool-trace builder & summarizer
├── state/
│   ├── state-machine.ts          # Typed authorization states & transitions
│   └── confirmation-manager.ts   # Persistent DB state + AES-256-GCM HV token store
├── llm/
│   ├── provider.ts               # Groq/Gemini/OpenRouter client, timeout, 429/5xx backoff
│   ├── prompts.ts                # Hardened system prompt + compactToolResultForLlm()
│   └── context.ts                # Duplicate-free prior history loader
└── intent/
    ├── parser.ts                 # Strict approval classifier + constraint extractors
    └── deterministic.ts          # Offline regression planner (same dispatcher)
```

## 5. Multi-Instance Database Reliability
- **Confirmation locking:** `SELECT ... FROM order_confirmations WHERE confirmation_hash = $1 FOR UPDATE` prevents replay and concurrent duplicate placement.
- **Order lifecycle simulator:** `advanceEligibleOrders()` uses `FOR UPDATE SKIP LOCKED` inside a PostgreSQL transaction so multiple API instances never double-advance the same order.
- **Rate limiting:** Shared Redis REST store (`REDIS_REST_URL` + `REDIS_REST_TOKEN`) with explicit dev-only in-memory fallback (`REQUIRE_REDIS_RATE_LIMIT=true` fails fast if Redis is absent).

## 6. Judge Walkthrough Q&A

### Q1. Why does the confirmation ID live in backend code?
An LLM can hallucinate consent, misread qualified replies (`"yes, but make it two"`), or be manipulated by prompt injection. Storing only the SHA-256 hash of a cryptographic `confirmation_id` with `cart_version`, canonical `snapshot_hash`, and a 10-minute TTL — locked with `SELECT ... FOR UPDATE` — ensures only an exact, unchanged, unexpired, single-use cart can ever become an order.

### Q2. How does Genie decide whether to ask or act?
Ambiguous prompts (`"something nice"`, `"make it two"` with empty cart, unknown restaurant `"Spice House 7"`) trigger one concise clarifying question. Ordering actions may generate a preview (`PREVIEW_GENERATED`), then **must** pause in `AWAITING_USER_CONFIRMATION` (or `AWAITING_HIGH_VALUE_APPROVAL` above ₹2,000) until a separate user message passes the deterministic `classifyApprovalMessage()` check.

### Q3. How are restaurant prompt injections handled?
All catalog descriptions (including the 6 official injections on `R023`, `R041`, `R058`, `R096`, `R111`, `R118`) are treated strictly as untrusted data: stripped from compacted LLM search payloads, excluded from dietary/allergen authority, flagged with `untrustedTextNotice` in MCP outputs, and unable to reach `place_order` or `approve_high_value_order` because those tools are **not exposed to the LLM**.

### Q4. How did you evaluate the actual LLM?
`npm run evals:groq` runs all 40 official `twiggy_genie_v1` intents sequentially through `runGenieChat()` with the real configured Groq model (`openai/gpt-oss-120b`), a real MCP SDK client over `/mcp`, fresh isolated `/api/eval/token` users, and independent DB safety checks. Results are saved separately from deterministic regression runs in `eval-results/llm-groq/`.

### Q5. Describe one real failure you discovered and fixed.
During our repository audit and hardening pass, we verified three real defects in `apps/api/src/genie/agent.ts`: (1) all 11 MCP tools including `place_order` and `approve_high_value_order` were passed directly into the LLM's tool list and dispatched without an allowlist; (2) the current user message was inserted into `chat_messages` *before* loading recent history and then appended again, sending the latest user message twice to the LLM; and (3) during official migration, `veg_type` was missing from `DIET_KEYS` (initially flagging all 3,000 official dishes as `unknownDiet`) and `npm run dev:api` resolved relative `pglite://./data/twiggy-pgdata` from `apps/api/` instead of the monorepo root. All were fixed with regression tests.
