# Twiggy Genie — Production Deployment

This document describes the live production deployment of **Twiggy Genie** across Vercel, Render, and Render PostgreSQL.

> **Security notice:** This document intentionally omits all secret values (API keys, database URLs, signing secrets, and access tokens). Configure secrets strictly in the Render and Vercel dashboards.

---

## Live Endpoints

| Component | Platform | URL |
|---|---|---|
| Frontend Web App | Vercel (Hobby / Free) | `https://twiggy-genie-web-six.vercel.app` |
| Backend Commerce API | Render Web Service (Free) | `https://twiggy-genie-api-toww.onrender.com` |
| Health Check | Render Web Service (Free) | `https://twiggy-genie-api-toww.onrender.com/health` |
| Remote MCP Endpoint | Render (Streamable HTTP) | `https://twiggy-genie-api-toww.onrender.com/mcp` |
| Dataset Info | Render API | `https://twiggy-genie-api-toww.onrender.com/api/dataset/info` |
| Eval Token Endpoint | Render API | `POST https://twiggy-genie-api-toww.onrender.com/api/eval/token` |

- **GitHub Repository:** `https://github.com/Deepak06-v/Twiggy-genie`
- **Production Branch:** `main`

---

## Architecture & Hosting Configuration

### 1. Backend API & MCP Server (Render)

Defined in [`render.yaml`](./render.yaml):

- **Service name:** `twiggy-genie-api` (region: Singapore, plan: `free`)
- **Runtime:** Node.js (monorepo root directory)
- **Branch:** `main` (connected to `Deepak06-v/Twiggy-genie`)
- **Build Command:** `npm install --include=dev`
- **Start Command:** `npx tsx apps/api/src/server.ts`
- **Health Check Path:** `/health`
- **Port Binding:** Uses `process.env.PORT ?? process.env.API_PORT ?? 4000` on `0.0.0.0`.
- **Startup Initialization:** Runs database migrations and `ensureOfficialDatasetSeeded(db)` idempotently (`ON CONFLICT (id) DO NOTHING`) when fewer than 120 official restaurants or 3,000 official dishes are present.

### 2. Persistent Database (Render PostgreSQL)

- **Service name:** `twiggy-genie-db` (PostgreSQL 18.7, region: Singapore, plan: `free`)
- **Production safeguard:** Embedded PGlite is disabled when `NODE_ENV=production`; the API requires a `postgres://` or `postgresql://` `DATABASE_URL` and fails startup if unavailable.
- **Official dataset loaded:** `120` restaurants (`R001–R120`), `3,000` dishes (`D0001–D3000`), `6` cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`), `40` official intents.
- **Expiration limitation:** Render's **Free** PostgreSQL database expires on **January 25, 2027** unless upgraded to a paid plan or migrated to another PostgreSQL provider (e.g., Neon, Supabase).

### 3. Frontend Web App (Vercel)

- **Project name:** `twiggy-genie-web` (plan: Hobby / Free)
- **Framework:** Next.js 16 (React 19, Tailwind CSS v4)
- **Root Directory:** `apps/web`
- **Monorepo Build Setting:** *"Include files outside the root directory in the Build Step"* is **enabled**.
- **Install Command Override:**
  ```bash
  if [ -f ../../package.json ]; then cd ../..; fi && npm install --include=dev
  ```
  This is required because `@types/node` and shared workspace dependencies are defined in the repository root `package.json`.
- **Build Command:** `npm run build` (Next.js default output)
- **Repository link note:** Deployed from the cloned repository `wagishwali-bot/twiggy-genie-web` because `Deepak06-v/Twiggy-genie` was outside the connected Vercel GitHub App scope. Pushes to `Deepak06-v/Twiggy-genie` do **not** automatically trigger Vercel deployments until synced or reconnected.

---

## Required Environment Variables (Names Only)

### Render (`twiggy-genie-api`)

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Set to `production` |
| `DATABASE_URL` | Render PostgreSQL internal connection URL |
| `DATASET_MODE` | Set to `official` |
| `AUTH_SECRET` | Cryptographically random signing secret (auto-generated on Render) |
| `EVAL_TOKEN_SECRET` | Separate random secret for eval token creation (auto-generated on Render) |
| `SESSION_TTL_HOURS` | Session duration (`168`) |
| `CONFIRMATION_TTL_MINUTES` | Order confirmation expiry (`10`) |
| `CURRENCY` | `INR` |
| `DELIVERY_SPEED_KMPH` | ETA calculation speed (`22`) |
| `DELIVERY_DISTANCE_MULTIPLIER` | Road distance multiplier (`1.35`) |
| `HIGH_VALUE_THRESHOLD_INR` | Two-step high-value approval threshold (`2000`) |
| `ORDER_SIMULATOR_INTERVAL_SECONDS` | Order status progression interval (`5`) |
| `FRONTEND_URL` | Exact Vercel origin without trailing slash (`https://twiggy-genie-web-six.vercel.app`) |
| `LLM_PROVIDER` | `groq` |
| `LLM_MODEL` | `openai/gpt-oss-120b` |
| `LLM_API_KEY` | Secret API key for Groq (optional — leave unset to run deterministic MCP planner fallback) |
| `REDIS_REST_URL` *(optional)* | Shared Redis REST endpoint for multi-instance rate limiting |
| `REDIS_REST_TOKEN` *(optional)* | Shared Redis REST token |

### Vercel (`twiggy-genie-web`)

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://twiggy-genie-api-toww.onrender.com` |
| `NEXT_PUBLIC_MCP_URL` | `https://twiggy-genie-api-toww.onrender.com/mcp` |

---

## Redeploying & Viewing Logs

### Render (Backend API & Database)
1. Pushing to `main` on `https://github.com/Deepak06-v/Twiggy-genie` triggers automatic deployment of `twiggy-genie-api`.
2. To trigger a manual redeploy or update environment variables (e.g., adding `LLM_API_KEY`): **Render Dashboard → `twiggy-genie-api` → Environment / Manual Deploy → Deploy latest commit**.
3. To inspect logs: **Render Dashboard → `twiggy-genie-api` → Logs**.
4. Verify health after deploy:
   ```bash
   curl https://twiggy-genie-api-toww.onrender.com/health
   ```

### Vercel (Frontend)
1. Because the Vercel project is linked to `wagishwali-bot/twiggy-genie-web`, sync changes from `Deepak06-v/Twiggy-genie` (`main`) or reconnect the project directly to `Deepak06-v/Twiggy-genie` in **Vercel Dashboard → `twiggy-genie-web` → Settings → Git**.
2. To redeploy after changing `NEXT_PUBLIC_*` environment variables: **Vercel Dashboard → `twiggy-genie-web` → Deployments → Redeploy**.
3. To inspect build and runtime logs: **Vercel Dashboard → `twiggy-genie-web` → Logs / Deployments**.

---

## Verified Production Smoke Tests (2026-12-26)

- **Backend Health (`/health`):** `status: ok`, `dbDriver: postgres`, `datasetMode: official`, `restaurants: 120`, `dishes: 3000`.
- **CORS Preflight:** `OPTIONS /api/auth/signup` from `https://twiggy-genie-web-six.vercel.app` returned `204` with exact `Access-Control-Allow-Origin` and `Access-Control-Allow-Credentials: true`.
- **Streamable HTTP MCP (`/mcp`):** 13/13 checks passed (unauthenticated `401`, 11 tools discovered, `search_restaurants`, `get_menu`, Jain diet violation block, closed restaurant block, cart calculation, `place_order`, confirmation replay block, `track_order`, cross-user isolation block, `cancel_order`, and `> ₹2,000` high-value approval block).
- **Live Browser E2E (`https://twiggy-genie-web-six.vercel.app`):** Homepage, signup, session persistence across reload, Genie SSE chat streaming with MCP tool trace pills, `/restaurants` catalog + menu drawer + safety badges + add to cart, live cart preview/order placement/order lifecycle SSE stepper/cancellation, `/profile`, and `/mcp` developer hub all verified with zero CORS errors, zero console errors, zero HTTP 4xx/5xx responses, and zero `localhost` requests.

---

## Known Limitations

1. **Render Free Web Service sleep:** Spins down after inactivity; the first request after idle may take ~50s+ to wake up.
2. **Render Free PostgreSQL expiration:** `twiggy-genie-db` expires on **January 25, 2027** unless upgraded or migrated.
3. **LLM API key on Render:** `LLM_API_KEY` is currently unset in the Render dashboard for security; Genie operates cleanly on its deterministic MCP-planner fallback until you paste your rotated Groq API key directly into **Render → `twiggy-genie-api` → Environment**.
4. **Rate limiter store:** Redis (`REDIS_REST_URL` / `REDIS_REST_TOKEN`) is not provisioned on Render, so rate limiting runs in memory (`rateLimitStore: "memory"`), suitable for a single instance only.
5. **Vercel repository sync:** Connected to the cloned repository `wagishwali-bot/twiggy-genie-web`; future commits to `Deepak06-v/Twiggy-genie` require manual sync or reconnecting the Vercel GitHub App.
6. **Client-side auth token storage:** The web app preserves bearer-token authentication for cross-origin Vercel ↔ Render compatibility (rather than cross-site `SameSite=Lax` cookies).
