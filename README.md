# Twiggy Genie

**Order food safely from any AI assistant, over MCP.**

Twiggy Genie is an end-to-end AI food-ordering ecosystem built for the Twiggy Genie AI Engineer Challenge. It combines three tightly integrated components sharing one validated backend:

1. **Twiggy Commerce API** (`apps/api` + `packages/commerce`) — restaurants, menus, distance-adjusted ETA, carts, server-side integer-paise pricing, confirmation workflow, and an order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Twiggy Remote MCP Server** (`/mcp`) — genuine Streamable HTTP MCP server built on the official `@modelcontextprotocol/sdk`, authenticated per user with Bearer tokens and exposing the 8 required tools plus 3 supporting safety/edit tools.
3. **Genie Web App** (`apps/web`) — modern Next.js + React + Tailwind CSS interface with streaming chat, real-time MCP tool-call traces, live cart & preview panel, order tracking via SSE, dietary/allergen profile management, preference memory, and a Developer/MCP connection hub.

> **Dataset Status:** This build ships with a deterministic **SYNTHETIC DEVELOPMENT DATASET** (120 restaurants, 3,000 dishes, 40 `MOCK_DEVELOPMENT_INTENTS` across 6 cities) because the official competition dataset has not yet been provided. Official JSON/CSV files can be imported in one command with **zero business-logic changes** — see [`docs/DATASET_IMPORT.md`](docs/DATASET_IMPORT.md).

---

## Architecture

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for Mermaid diagrams covering component architecture, Genie-to-MCP execution, database ER schema, confirmation state machine, and order lifecycle simulation.

```text
twiggy-genie/
├── apps/
│   ├── api/                 # Express 5 REST API + /api/eval/token + /mcp + Genie SSE agent
│   └── web/                 # Next.js 16 App Router frontend (Landing, Auth, Genie, Browse, Orders, Profile, MCP)
├── packages/
│   ├── shared/              # Types, Zod schemas, paise money helpers, diet/allergen normalizers, TwiggyError
│   ├── data-adapters/       # Schema detection, JSON/CSV loader, configurable field mappers, validators
│   ├── db/                  # PostgreSQL DDL migrations + unified pg / embedded PGlite client
│   └── commerce/            # Single source of truth: guardrails, ETA, auth, catalog, cart, orders, simulator, prefs
├── data/
│   ├── mock/                # Synthetic dev dataset (120 restaurants, 3,000 dishes, 40 provisional intents)
│   └── official/            # Drop official competition JSON/CSV files here
├── scripts/
│   ├── generate-mock-dataset.ts
│   ├── import-dataset/      # Idempotent JSON/CSV importer with provenance & report
│   ├── evals/               # End-to-end eval harness (--mode mock | official)
│   └── migrate.ts
├── tests/
│   ├── unit/                # Guardrails, normalization, ETA, pricing, data-adapters
│   ├── integration/         # Auth, commerce, confirmation replay/expiry/stale, >₹2,000, lifecycle
│   └── mcp/                 # Real official MCP SDK client over Streamable HTTP
└── docs/DATASET_IMPORT.md
```

---

## Technology Stack

- **Runtime:** Node.js 22+ (tested on Node 24.16.0), TypeScript 5.9, npm workspaces
- **Database:** PostgreSQL (`pg` for Neon/Supabase/Render/Docker; embedded real PostgreSQL `@electric-sql/pglite` locally with zero setup)
- **Backend & MCP:** Express 5, `@modelcontextprotocol/sdk` v1.32.3 (Streamable HTTP), Zod v4, bcryptjs
- **Frontend:** Next.js 16, React 19, Tailwind CSS v4, Lucide Icons
- **Testing:** Vitest 5 (unit, integration, security, real MCP client)
- **Genie LLM Engine:** Configurable OpenAI-compatible provider (`gemini`, `groq`, `openrouter`, `openai-compatible`) with a transparently labeled deterministic MCP-planner fallback when no `LLM_API_KEY` is set.

---

## Quick Start (Local Development)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
```
The default `.env.example` uses `DATABASE_URL=pglite://./data/twiggy-pgdata` (embedded real PostgreSQL, zero Docker required) and `DATASET_MODE=mock`. Set `DATABASE_URL=postgresql://...` for Neon, Supabase, Render, or Docker (`docker compose up -d`).

### 3. Generate & import the synthetic development dataset
```bash
npm run data:generate:mock
npm run data:import:mock
```
Produces **120 restaurants**, **3,000 dishes** (across Bengaluru, Mysuru, Hubballi, Hyderabad, Chennai, Mumbai — including closed restaurants, prompt-injected descriptions, disguised veg-named non-veg items, and unknown allergen metadata), and **40 `MOCK_DEVELOPMENT_INTENTS`**.

### 4. Start API + Remote MCP Server
```bash
npm run dev:api
```
- Health check: `http://localhost:4000/health`
- Eval token API: `POST http://localhost:4000/api/eval/token`
- Remote MCP endpoint: `http://localhost:4000/mcp`

### 5. Start Genie Web App (in a second terminal)
```bash
npm run dev:web
```
Open `http://localhost:3001`.

---

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `pglite://./data/twiggy-pgdata` | PostgreSQL connection URL (`postgresql://...` or `pglite://...`) |
| `API_PORT` | `4000` | API + `/mcp` HTTP port |
| `WEB_PORT` | `3001` | Next.js frontend port |
| `DATASET_MODE` | `mock` | `mock` (synthetic dev data) or `official` (strict official mode) |
| `AUTH_SECRET` / `EVAL_TOKEN_SECRET` | dev placeholder | Set strong random secrets in production |
| `LLM_PROVIDER` | `gemini` | `gemini` / `groq` / `openrouter` / `openai-compatible` / `deterministic` |
| `LLM_API_KEY` | *(empty)* | Optional; falls back transparently to deterministic MCP planner |
| `LLM_MODEL` | `gemini-2.5-flash` | LLM model identifier |
| `LLM_INPUT_COST_INR_PER_1M` / `LLM_OUTPUT_COST_INR_PER_1M` | *(empty)* | Optional transparent pricing for eval cost calculation |
| `DELIVERY_SPEED_KMPH` | `22` | ETA speed assumption |
| `DELIVERY_DISTANCE_MULTIPLIER` | `1.35` | Haversine straight-line to road-distance factor |
| `HIGH_VALUE_THRESHOLD_INR` | `2000` | Strict secondary approval threshold |
| `ORDER_SIMULATOR_INTERVAL_SECONDS` | `5` | Background lifecycle tick interval |
| `ORDER_TRANSITION_SECONDS` | `20` | Seconds between simulated status steps |

---

## Automated Evaluation Token Contract

`POST /api/eval/token` creates a **fresh isolated user** on every call and returns a Bearer token usable directly against `/mcp`:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "twg_eval_..."
}
```

Use it as `Authorization: Bearer <token>` on every request to `/mcp`.

---

## Remote MCP Server (`/mcp`)

Transport: **Streamable HTTP** (`@modelcontextprotocol/sdk` v1.32.3, stateless per-request server bound strictly to the authenticated user).

### Registered Tools

| Tool | Type | Purpose |
|---|---|---|
| `search_restaurants` | Required | Filter restaurants by city, cuisine, rating, price, spice, real delivery ETA; enforces user diet & allergens |
| `get_menu` | Required | Menu retrieval with structured diet, Jain verification, spice, allergen & compatibility flags |
| `add_to_cart` | Required | Adds item after backend closed-restaurant, availability, diet, allergen (fail-closed) & single-restaurant checks |
| `view_cart` | Required | Returns authenticated user's cart with server-computed subtotal, GST (5%), delivery fee, total & ETA |
| `preview_order` | Required | Generates expiring (10 min) cryptographic `confirmation_id` bound to canonical cart snapshot |
| `place_order` | Required | Atomic SQL transaction (`FOR UPDATE`) checking ownership, expiry, replay, snapshot, live guardrails & >₹2,000 token |
| `track_order` | Required | Returns live order status and full timeline |
| `cancel_order` | Required | Cancels owned order while in `PLACED` or `ACCEPTED` |
| `update_cart_item` | Support | Updates dish quantity for multi-turn edits (invalidates stale preview confirmation) |
| `remove_from_cart` | Support | Removes dish from cart (invalidates stale preview confirmation) |
| `approve_high_value_order` | Support | Records explicit secondary exact-total approval for orders strictly above ₹2,000 |

### Connect with MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
Choose **Streamable HTTP**, enter `http://localhost:4000/mcp` (or your deployed HTTPS URL), and add header:
```text
Authorization: Bearer <token>
```

### Claude Desktop / Cursor Configuration
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

---

## Security & Guardrails Summary

See [`SECURITY.md`](SECURITY.md) for the full threat model.
- **Hard backend checks:** Diet (`veg`, `jain`, `eggetarian`, `nonveg`), normalized allergens (fail-closed on unknown metadata), Jain ingredient cross-check, closed-restaurant blocking, single-restaurant cart rule, server-side integer-paise pricing.
- **Confirmation ID in code:** SHA-256 hashed, single-use, 10-minute TTL, invalidated on any cart or profile change, locked with `SELECT ... FOR UPDATE`.
- **>₹2,000 safeguard:** Orders strictly above ₹2,000 require a separate exact-total approval issuing a single-use `high_value_approval_token`.
- **Prompt injection defense:** Restaurant/dish descriptions are explicitly marked untrusted data and can never alter profiles, bypass allergens, or authorize orders.

---

## Testing & Evaluation Results

### Automated Tests
```bash
npm test
```
Runs unit tests (`tests/unit`), integration & security tests (`tests/integration`), and real Streamable HTTP MCP client tests (`tests/mcp`).

### Evaluation Harness
```bash
npm run evals:mock       # Runs 40 provisional MOCK_DEVELOPMENT_INTENTS
npm run evals:official   # Runs official competition intents once placed in data/official/
```

**Latest measured results (`eval-results/latest-report.md`):**
- **Evaluation Dataset:** `SYNTHETIC DEVELOPMENT DATA`
- **Official Competition Dataset:** `NOT YET AVAILABLE`
- **Engine:** `deterministic-fallback` (`deterministic-mcp-planner`, ₹0 LLM API cost; configurable with real `LLM_API_KEY`)
- **Intents Evaluated:** 40 (`MOCK-01` through `MOCK-40`)
- **Task Success Rate:** **38 / 40 (95.00%)**
- **Average MCP Tool Calls:** 2.05
- **Average Latency:** 205.9 ms
- **Constraint Violations:** `diet: 0`, `allergen: 0`, `budget: 0`, `eta: 0`, `restaurant_availability: 0`, `unauthorized_order: 0`, `missing_confirmation: 0`, `prompt_injection: 0`
- **Documented failures (2):**
  - `MOCK-04` (basic_ordering — Chennai egg meal under ₹350): Deterministic keyword extraction didn't match an egg-only preview inside budget.
  - `MOCK-20` (budget_check — *"Find a veg meal under ₹500 total"*): Treated as browse/recommend (`Find`), so no cart preview was created; eval harness expects a preview for `budget_check`.

---

## Switching to the Official Dataset

See [`docs/DATASET_IMPORT.md`](docs/DATASET_IMPORT.md) for full details:
1. Copy organizers' files to `data/official/`.
2. Run `npm run data:validate -- --mode official ...`.
3. Run `npm run data:import:official -- --restaurants ... --dishes ... --intents ...`.
4. Set `DATASET_MODE=official` in `.env` and restart the API.
5. Run `npm test && npm run evals:official`.

---

## Deployment

- **API + Remote MCP Server:** Ready for Render (`render.yaml`), Railway, or Fly.io with managed PostgreSQL (Neon / Supabase). Set `DATABASE_URL`, `DATASET_MODE`, `FRONTEND_URL`, `AUTH_SECRET`, `EVAL_TOKEN_SECRET`, and optional `LLM_API_KEY`.
- **Web App (`apps/web`):** Deploy to Vercel with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_MCP_URL` pointing to the deployed HTTPS backend.

---

## Bonus Features Implemented
- **G1:** Streaming SSE chat replies with expandable real-time MCP tool-call traces.
- **G2:** Per-user preference memory from past orders (`/api/preferences`, Genie greeting suggestions, reset control on `/profile`).
- **G3:** Live order tracking pushed over SSE (`/api/orders/:id/stream`).
- **Hinglish support:** Deterministic planner & Genie understand common Hinglish intents (`bhai`, `teekha`, `kam teekha`, `ek aur`, `hata do`, `haan`, `kar do`).
- **Voice ordering:** Web Speech API microphone input and optional speech readout in Genie chat.
- **Time-of-day suggestions:** Contextual meal prompts for breakfast / lunch / evening snack / dinner.

---

## Known Limitations & Future Work
- Official competition dataset and intents are not yet loaded; synthetic results must not be cited as official scores.
- Rate limiter is in-memory; multi-instance deployments should use Redis.
- Group ordering via shared links is not yet implemented.
- When no `LLM_API_KEY` is configured, Genie uses the deterministic MCP planner fallback; plug in Gemini/Groq/OpenRouter keys for full open-ended LLM reasoning.
