# Twiggy Genie — System Architecture

Twiggy Genie is a modular monorepo where **all three surfaces** — the REST Commerce API, the remote Streamable HTTP MCP Server, and the Genie Web Agent — share the exact same validated business logic and security guardrails.

## High-Level Component Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    Web["Genie Web App\n(Next.js + React)"]
    External["Claude / Cursor /\nMCP Inspector"]
    Eval["Automated Eval\nHarness"]
  end

  subgraph API["Twiggy API Server (apps/api)"]
    REST["REST API\n/api/* & /api/eval/token"]
    Genie["Genie Agent\n/api/genie/chat (SSE)"]
    MCP["Remote MCP Server\n/mcp (Streamable HTTP)"]
    Sim["Order Lifecycle\nSimulator Worker"]
  end

  subgraph Core["Shared Packages"]
    Commerce["@twiggy/commerce\n(Auth, Catalog, Cart, Orders,\nGuardrails, ETA, Preferences)"]
    Adapters["@twiggy/data-adapters\n(JSON/CSV, Mapping, Validation)"]
    Shared["@twiggy/shared\n(Types, Zod Schemas, Money)"]
  end

  DB[("PostgreSQL\n(pg in prod / PGlite locally)")]

  Web --> REST
  Web --> Genie
  External -->|"Authorization: Bearer"| MCP
  Eval --> REST
  Eval -->|"Authorization: Bearer"| MCP
  Genie -->|"Official MCP SDK Client\n(StreamableHTTPClientTransport)"| MCP

  REST --> Commerce
  MCP --> Commerce
  Sim --> Commerce
  Commerce --> DB
  Adapters --> DB
  Commerce --> Shared
```

## Shared MCP Execution Path (Zero Security Divergence)

Genie does **not** bypass the MCP server with weaker direct helpers. When a user sends a chat message to `POST /api/genie/chat`:
1. The API authenticates the user's bearer token.
2. Genie instantiates an official `@modelcontextprotocol/sdk` `Client` with `StreamableHTTPClientTransport` targeting `/mcp` using that user's bearer token.
3. Every restaurant search, menu lookup, cart mutation, order preview, secondary approval, order placement, tracking, and cancellation flows through `/mcp` → `packages/commerce`.
4. External clients (Claude Desktop, Cursor, MCP Inspector, hidden grading suite) hit the exact same `/mcp` endpoint with the exact same Zod schemas and guardrails.

## Database Entity Relationships

```mermaid
erDiagram
  users ||--o{ auth_tokens : has
  users ||--|| carts : owns
  users ||--o{ orders : places
  users ||--o{ order_confirmations : receives
  users ||--o{ chat_sessions : starts
  users ||--o| user_preferences : remembers
  restaurants ||--o{ dishes : serves
  carts ||--o{ cart_items : contains
  dishes ||--o{ cart_items : references
  orders ||--o{ order_status_history : logs
  chat_sessions ||--o{ chat_messages : stores
```

## Order Confirmation & High-Value (> ₹2,000) Safeguard

```mermaid
sequenceDiagram
  participant C as Client / Genie
  participant M as MCP Server (/mcp)
  participant G as Guardrails & DB TX

  C->>M: add_to_cart(dish_id, qty)
  M->>G: validateRestaurant + Diet + Allergens (fail-closed)
  G-->>M: Cart updated, version++, old confirmations invalidated

  C->>M: preview_order(budget_limit_inr?)
  M->>G: Revalidate live DB + compute paise total + snapshot hash
  G-->>M: Cryptographic confirmation_id (SHA-256 stored, 10m TTL)
  Note over M: If total > ₹2,000: requiresHighValueApproval = true

  alt Total > ₹2,000
    C->>M: approve_high_value_order(confirmation_id, exact_total)
    G-->>M: Secondary high_value_approval_token (SHA-256 stored)
  end

  C->>M: place_order(confirmation_id, approval_token?)
  M->>G: BEGIN TX + SELECT ... FOR UPDATE on order_confirmations
  G->>G: Check ownership → used → invalidated → expiry → live snapshot → high-value token
  G->>G: Insert order + status history + mark confirmation used + clear cart
  G-->>M: Order placed (PLACED)
```

## Why the Confirmation ID Lives in Code (Not the Prompt)

An LLM can hallucinate consent, misunderstand ambiguous replies, or be steered by prompt injection in restaurant descriptions. By generating an unpredictable `confirmation_id` in backend code, storing only its SHA-256 hash alongside the exact `snapshot_hash` and `cart_version`, locking the row with `FOR UPDATE` inside a PostgreSQL transaction, and invalidating it on every cart or profile change, **no prompt failure or malicious client can ever place an unconfirmed, stale, altered, or duplicate order**.

## Order Lifecycle Simulator

The persisted `orders.next_transition_at` column drives automatic transitions:
`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (with `CANCELLED` allowed strictly from `PLACED` and `ACCEPTED`).
Both a background timer interval (`ORDER_SIMULATOR_INTERVAL_SECONDS`) and lazy catch-up on `track_order` / `GET /api/orders` ensure orders progress reliably even if the browser closes.

## Delivery ETA Calculation

- **With coordinates:** Haversine great-circle distance × `DELIVERY_DISTANCE_MULTIPLIER` (default `1.35` road factor) ÷ `DELIVERY_SPEED_KMPH` (default `22 km/h`) + `dish.prep_minutes` (`estimationMethod: "haversine_road_adjusted"`).
- **Without coordinates:** Documented city-level travel fallback (`DEFAULT_BASE_CITY_TRAVEL_MINUTES`, default `12 min`) + `dish.prep_minutes` (`estimationMethod: "city_level_fallback"`).

## Dataset Replacement & Provenance

All restaurant and dish records carry `dataset_source` (`'mock'` or `'official'`). Queries filter strictly by the configured `DATASET_MODE`, preventing silent mixing of synthetic fixtures and official competition records.
