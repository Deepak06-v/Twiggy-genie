# Twiggy Genie — System Architecture

Twiggy Genie is a modular monorepo running exclusively on the official **`twiggy_genie_v1`** dataset (`120` restaurants `R001`–`R120`, `3,000` dishes `D0001`–`D3000`, `40` official intents across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai).

All three surfaces — the REST Commerce API, the remote Streamable HTTP MCP Server, and the Genie Web Agent — share the exact same validated commerce logic and security guardrails.

## Component Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    Web["Genie Web App\n(Next.js 16 + React 19)"]
    External["Claude / Cursor /\nMCP Inspector"]
    Eval["Official Eval\nHarness"]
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

## Shared MCP Execution Path
Genie does **not** call separate weaker commerce helpers. On every `POST /api/genie/chat`, it instantiates `@modelcontextprotocol/sdk`'s `Client` + `StreamableHTTPClientTransport` targeting `/mcp` with the user's bearer token. External MCP clients and Genie execute identical schemas, auth rules, and guardrails.

## Confirmation ID & >₹2,000 Approval Flow

```mermaid
sequenceDiagram
  participant C as Client / Genie
  participant M as MCP Server (/mcp)
  participant G as Guardrails & PostgreSQL TX

  C->>M: add_to_cart(dish_id, qty)
  M->>G: Validate open restaurant + diet + allergens
  G-->>M: Cart updated, version++, open confirmations invalidated

  C->>M: preview_order(budget_limit_inr?)
  M->>G: Revalidate live DB + paise total + snapshot hash
  G-->>M: confirmation_id (SHA-256 stored, 10m TTL)

  alt Total strictly > ₹2,000
    C->>M: approve_high_value_order(confirmation_id, exact_total)
    G-->>M: high_value_approval_token (SHA-256 stored)
  end

  C->>M: place_order(confirmation_id, approval_token?)
  M->>G: BEGIN TX + SELECT ... FOR UPDATE
  G->>G: Ownership → used → invalidated → expiry → live recheck → snapshot → HV token
  G-->>M: Order created (PLACED), confirmation consumed, cart cleared
```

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

## ETA & Order Lifecycle Simulator
- **ETA:** Haversine great-circle distance × `DELIVERY_DISTANCE_MULTIPLIER` (`1.35`) ÷ `DELIVERY_SPEED_KMPH` (`22 km/h`) + `prep_minutes`, with documented `city_level_fallback` when coordinates are absent.
- **Lifecycle:** `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (`CANCELLED` allowed strictly in `PLACED` / `ACCEPTED`). Driven by persisted `next_transition_at` on both a background interval and lazy catch-up on read.
