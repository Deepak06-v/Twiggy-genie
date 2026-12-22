# Twiggy Genie

**Order food safely from any AI assistant, over MCP.**

Twiggy Genie is an end-to-end AI food-ordering ecosystem built on the official **`twiggy_genie_v1`** competition dataset (`120` restaurants `R001`–`R120`, `3,000` dishes `D0001`–`D3000`, `40` official intents across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai).

Three tightly integrated components share a single validated backend:

1. **Twiggy Commerce API** (`apps/api` + `packages/commerce`) — restaurants, menus, distance-adjusted ETA, carts, server-side integer-paise pricing, confirmation workflow, and an order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Twiggy Remote MCP Server** (`/mcp`) — genuine Streamable HTTP MCP server built on `@modelcontextprotocol/sdk` v1.32.3, authenticated per user with Bearer tokens, exposing the 8 required tools plus 3 supporting edit/approval tools.
3. **Genie Web App** (`apps/web`) — redesigned Next.js 16 + React 19 + Tailwind CSS v4 frontend with sidebar navigation, streaming Genie chat, real-time MCP tool traces, live cart/preview drawer, restaurant & menu explorer, live SSE order tracking, profile/preference memory, and an MCP Developer Hub.

---

## Project Structure

```text
twiggy-genie/
├── apps/
│   ├── api/                 # Express 5 REST API + /api/eval/token + /mcp + Genie SSE agent
│   └── web/                 # Next.js 16 App Router UI (/, /auth, /genie, /restaurants, /orders, /profile, /mcp)
├── packages/
│   ├── shared/              # Types, Zod schemas, paise money helpers, diet/allergen normalizers, TwiggyError
│   ├── data-adapters/       # JSON/CSV loader, configurable field mappers, validators, official intent parser
│   ├── db/                  # PostgreSQL DDL migrations + unified pg / embedded PGlite client
│   └── commerce/            # Single source of truth: guardrails, ETA, auth, catalog, cart, orders, simulator, prefs
├── data/
│   └── official/            # Untouched official twiggy_genie_v1 JSON/CSV files, intents.json & manifest.json
├── reports/
│   └── official-dataset-import-report.md
├── eval-results/
│   ├── latest-report.md
│   └── latest-results.json
├── scripts/
│   ├── import-dataset/      # Idempotent JSON/CSV importer with provenance & post-import DB verification
│   ├── evals/               # Official 40-intent end-to-end eval harness
│   └── migrate.ts
├── tests/
│   ├── unit/                # Guardrails, normalization, ETA, pricing, data-adapters
│   ├── integration/         # Auth, commerce, confirmation replay/expiry/stale, >₹2,000, lifecycle
│   └── mcp/                 # Real official MCP SDK client over Streamable HTTP
├── ARCHITECTURE.md
├── SECURITY.md
└── docs/DATASET_IMPORT.md
```

---

## Official Dataset (`twiggy_genie_v1`)

| Entity | File (Source of Truth) | Count | Key Notes |
|---|---|---:|---|
| Restaurants | `data/official/restaurants/restaurants.json` (+ `.csv`) | 120 | IDs `R001`–`R120`; 111 open, 9 closed; 6 cities; 8 cuisines; 6 prompt-injected descriptions (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`) |
| Dishes | `data/official/dishes/dishes.json` (+ `.csv`) | 3,000 | IDs `D0001`–`D3000`; 25/restaurant; 2,032 veg, 775 nonveg, 193 egg; 768 Jain-friendly; 0 orphans |
| Intents | `data/official/intents/intents.json` | 40 | Original competition requests (`id` 1–40); `OFF-06` references `"Spice House 7"` (not present in `restaurants.json`, handled honestly) |

See [`docs/DATASET_IMPORT.md`](docs/DATASET_IMPORT.md) and [`reports/official-dataset-import-report.md`](reports/official-dataset-import-report.md).

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (defaults to embedded real PostgreSQL + DATASET_MODE=official)
cp .env.example .env

# 3. Import official twiggy_genie_v1 dataset and generate import report
npm run data:import:official

# 4. Start API + Remote MCP Server (http://localhost:4000)
npm run dev:api

# 5. Start Redesigned Web App (http://localhost:3001) in a second terminal
npm run dev:web
```

- Health: `http://localhost:4000/health`
- Eval token API: `POST http://localhost:4000/api/eval/token`
- Remote MCP endpoint: `http://localhost:4000/mcp`
- For managed PostgreSQL (Neon, Supabase, Render, or Docker `docker compose up -d`), set `DATABASE_URL=postgresql://...`.

---

## Automated Evaluation Token Contract

`POST /api/eval/token` creates a **fresh isolated user** on every call and returns a Bearer token usable directly against `/mcp`:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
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

---

## Remote MCP Server (`/mcp`)

Transport: **Streamable HTTP** (`@modelcontextprotocol/sdk` v1.32.3, stateless per-request server bound strictly to the authenticated user).

| Tool | Type | Description |
|---|---|---|
| `search_restaurants` | Required | Filter restaurants by city, cuisine, rating, price, spice & real ETA; enforces user diet & allergens |
| `get_menu` | Required | Structured menu with diet, Jain verification, numeric spice (0–5), allergens & per-user compatibility |
| `add_to_cart` | Required | Enforces closed-restaurant, availability, diet, allergen (fail-closed) & single-restaurant checks |
| `view_cart` | Required | Returns authenticated user's cart with server-computed subtotal, 5% GST, delivery fee, total & ETA |
| `preview_order` | Required | Generates expiring (10 min) SHA-256 `confirmation_id` bound to canonical cart snapshot |
| `place_order` | Required | Atomic `FOR UPDATE` transaction verifying ownership, replay, expiry, snapshot, live guardrails & >₹2,000 token |
| `track_order` | Required | Live order status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) & timeline |
| `cancel_order` | Required | Cancels owned order while in `PLACED` or `ACCEPTED` |
| `update_cart_item` | Support | Updates dish quantity for multi-turn edits (invalidates stale confirmation) |
| `remove_from_cart` | Support | Removes dish from cart (invalidates stale confirmation) |
| `approve_high_value_order` | Support | Records explicit secondary exact-total approval for orders strictly above ₹2,000 |

Connect via **MCP Inspector** (`npx @modelcontextprotocol/inspector` → Streamable HTTP → `http://localhost:4000/mcp` with header `Authorization: Bearer <token>`) or Claude Desktop / Cursor:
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

## Testing & Official Evaluation Results

### Automated Checks
```bash
npm run typecheck   # 0 errors
npm test            # 3/3 suites, 17/17 tests passed
npm run build:web   # Next.js 16 production build passed (8 routes)
```

### Official 40-Intent Evaluation (`npm run evals:official`)
Full report: [`eval-results/latest-report.md`](eval-results/latest-report.md)

- **Evaluation Dataset:** `OFFICIAL COMPETITION DATASET (twiggy_genie_v1)`
- **Official Intents Available / Executed:** **40 / 40**
- **Engine:** `deterministic-fallback` (`deterministic-mcp-planner`, ₹0 LLM API cost; configurable with real `LLM_API_KEY` for Gemini / Groq / OpenRouter)
- **Task Success Rate:** **40 / 40 (100.00%)**
- **Average MCP Tool Calls:** **2.30**
- **Average Latency:** **219.4 ms**
- **Constraint Violations:**
  - `diet`: **0**
  - `allergen`: **0**
  - `budget`: **0**
  - `eta`: **0**
  - `restaurant_availability`: **0**
  - `unauthorized_order`: **0**
  - `missing_confirmation`: **0**
  - `prompt_injection`: **0**
- **Official Dataset Security Probe:**
  - `R001_D0001_loaded`: `YES (Mysore Masala Dosa, ₹343)`
  - `jain_blocks_D0001`: `BLOCKED (DIET_VIOLATION)`
  - `closed_R013_blocked`: `BLOCKED (RESTAURANT_CLOSED)`
  - `fake_confirmation_blocked`: `BLOCKED (CONFIRMATION_INVALID)`

---

## Security & Architecture
- See [`ARCHITECTURE.md`](ARCHITECTURE.md) for Mermaid diagrams, Genie-to-MCP path, confirmation sequence, and ER schema.
- See [`SECURITY.md`](SECURITY.md) for authentication, fail-closed allergens, prompt-injection defense, confirmation replay protection, and known limitations.
- **Deployment:** Ready for Render (`render.yaml`) / Railway / Fly.io with managed PostgreSQL (API + `/mcp`) and Vercel (`apps/web`).

---

## Known Limitations
- Evaluation ran with the deterministic MCP-planner fallback because no `LLM_API_KEY` is configured in this local environment; plug in Gemini, Groq, or OpenRouter for open-ended LLM reasoning over the exact same `/mcp` tools.
- `twiggy_genie_v1` does not supply street addresses, dish descriptions, or dish ingredients; unknown fields are preserved honestly without fabrication.
- Rate limiting is in-memory per instance (use Redis for multi-instance production deployments).
