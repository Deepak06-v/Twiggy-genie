import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import {
  addToCart,
  approveHighValueOrder,
  cancelOrder,
  clearCart,
  clearUserPreferences,
  createEvalUserAndToken,
  createUserApiToken,
  getDatasetInfo,
  getMenu,
  getUserPreferences,
  listCities,
  listUserOrders,
  loginUser,
  placeOrder,
  previewOrder,
  removeFromCart,
  revokeToken,
  searchRestaurants,
  signupUser,
  trackOrder,
  updateCartItem,
  updateUserProfile,
  viewCart,
} from "@twiggy/commerce";
import type { TwiggyDatabase } from "@twiggy/db";
import {
  AddToCartInputSchema,
  ApproveHighValueOrderSchema,
  CancelOrderInputSchema,
  EvalTokenRequestSchema,
  GenieChatRequestSchema,
  isTwiggyError,
  LoginRequestSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  RemoveFromCartInputSchema,
  SignupRequestSchema,
  SpiceLevelSchema,
  DietSchema,
  TwiggyError,
  UpdateCartItemInputSchema,
  UpdateProfileSchema,
  type GenieStreamEvent,
} from "@twiggy/shared";
import { runGenieChat } from "./genie/agent.ts";
import { handleMcpHttpRequest } from "./mcp/server.ts";
import { clearSessionCookie, requireAuth, setSessionCookie } from "./middleware/auth.ts";
import { createRateLimiter, getRateLimitStore } from "./middleware/rate-limit.ts";

export interface AppOptions {
  db: TwiggyDatabase;
  mcpLoopbackUrl?: () => string;
}

export function createApp({ db, mcpLoopbackUrl }: AppOptions) {
  const app = express();
  app.disable("x-powered-by");

  const isProd = process.env.NODE_ENV === "production";
  const allowedOrigins = (process.env.FRONTEND_URL ?? "http://localhost:3001")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, cb) => {
        // Non-browser clients (CLI, MCP Inspector servers, curl, eval harness) send no Origin header
        if (!origin) return cb(null, true);
        const normalizedOrigin = origin.replace(/\/+$/, "");
        if (allowedOrigins.includes(normalizedOrigin)) return cb(null, true);
        // Allow localhost origins only in non-production development
        if (!isProd && (/^http:\/\/localhost:\d+$/.test(normalizedOrigin) || /^http:\/\/127\.0\.0\.1:\d+$/.test(normalizedOrigin))) {
          return cb(null, true);
        }
        return cb(new TwiggyError("FORBIDDEN", `CORS origin not allowed: ${origin}`, 403));
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "Accept", "Mcp-Session-Id", "Last-Event-ID"],
      exposedHeaders: ["Mcp-Session-Id", "X-RateLimit-Store"],
    }),
  );

  app.use(express.json({ limit: "2mb" }));

  const authRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: Number(process.env.AUTH_RATE_LIMIT_PER_MIN ?? 30),
    name: "auth",
  });
  const evalRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: Number(process.env.EVAL_TOKEN_RATE_LIMIT_PER_MIN ?? 60),
    name: "eval-token",
  });
  const llmRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: Number(process.env.LLM_RATE_LIMIT_PER_MIN ?? 40),
    name: "llm-chat",
  });
  const mcpRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: Number(process.env.MCP_RATE_LIMIT_PER_MIN ?? 240),
    name: "mcp",
  });
  const apiRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: Number(process.env.API_RATE_LIMIT_PER_MIN ?? 300),
    name: "api",
  });

  const authMiddleware = requireAuth(db);
  const mcpAuthMiddleware = requireAuth(db, { bearerOnly: true });

  // Health & Dataset Metadata
  app.get("/health", async (_req, res) => {
    const info = await getDatasetInfo(db);
    res.json({
      status: "ok",
      service: "twiggy-genie-api",
      dbDriver: db.driver,
      rateLimitStore: getRateLimitStore().kind,
      datasetMode: info.mode,
      restaurants: info.restaurantCount,
      dishes: info.dishCount,
      mcpEndpoint: "/mcp",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/dataset/info", apiRateLimit, async (_req, res, next) => {
    try {
      const info = await getDatasetInfo(db);
      res.json(info);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/cities", apiRateLimit, async (_req, res, next) => {
    try {
      const cities = await listCities(db);
      res.json({ cities });
    } catch (err) {
      next(err);
    }
  });

  // REQUIRED COMPETITION CONTRACT: POST /api/eval/token -> { token: "..." }
  app.post("/api/eval/token", evalRateLimit, async (req, res, next) => {
    try {
      const parsed = EvalTokenRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError("VALIDATION_ERROR", "Invalid eval token profile payload.", 400, {
          issues: parsed.error.issues,
        });
      }
      const { token } = await createEvalUserAndToken(db, parsed.data);
      // Exact documented response contract
      res.status(200).json({ token });
    } catch (err) {
      next(err);
    }
  });

  // Authentication & User Profile Routes
  app.post("/api/auth/signup", authRateLimit, async (req, res, next) => {
    try {
      const parsed = SignupRequestSchema.parse(req.body);
      const result = await signupUser(db, parsed);
      setSessionCookie(res, result.token);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/login", authRateLimit, async (req, res, next) => {
    try {
      const parsed = LoginRequestSchema.parse(req.body);
      const result = await loginUser(db, parsed.email, parsed.password);
      setSessionCookie(res, result.token);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/logout", authMiddleware, async (req, res, next) => {
    try {
      if (req.rawBearerToken) await revokeToken(db, req.rawBearerToken);
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/auth/me", authMiddleware, (req, res) => {
    res.json({ user: req.twiggyAuth!.user });
  });

  app.patch("/api/auth/profile", authMiddleware, async (req, res, next) => {
    try {
      const parsed = UpdateProfileSchema.parse(req.body);
      const user = await updateUserProfile(db, req.twiggyAuth!.user.id, parsed);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/api-token", authMiddleware, async (req, res, next) => {
    try {
      const label = typeof req.body?.label === "string" ? req.body.label.slice(0, 60) : "mcp-client";
      const issued = await createUserApiToken(db, req.twiggyAuth!.user.id, label);
      res.status(201).json(issued);
    } catch (err) {
      next(err);
    }
  });

  // Restaurants & Menus (uses authenticated user's diet/allergens/coordinates)
  app.get("/api/restaurants", authMiddleware, async (req, res, next) => {
    try {
      const q = req.query;
      const filters = {
        query: typeof q.query === "string" ? q.query : undefined,
        city: typeof q.city === "string" ? q.city : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        veg_only: q.veg_only === "true",
        diet: typeof q.diet === "string" ? DietSchema.parse(q.diet) : undefined,
        min_rating: q.min_rating !== undefined ? Number(q.min_rating) : undefined,
        max_price: q.max_price !== undefined ? Number(q.max_price) : undefined,
        min_price: q.min_price !== undefined ? Number(q.min_price) : undefined,
        max_eta_minutes: q.max_eta_minutes !== undefined ? Number(q.max_eta_minutes) : undefined,
        spice_level: typeof q.spice_level === "string" ? SpiceLevelSchema.parse(q.spice_level) : undefined,
        open_only: q.open_only === undefined ? true : q.open_only !== "false",
        limit: q.limit !== undefined ? Number(q.limit) : 25,
      };
      const restaurants = await searchRestaurants(db, req.twiggyAuth!.user, filters);
      res.json({ count: restaurants.length, restaurants });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/restaurants/:id/menu", authMiddleware, async (req, res, next) => {
    try {
      const q = req.query;
      const menu = await getMenu(db, req.twiggyAuth!.user, {
        restaurant_id: String(req.params.id),
        safe_only: q.safe_only === "true",
        max_price: q.max_price !== undefined ? Number(q.max_price) : undefined,
        spice_level: typeof q.spice_level === "string" ? SpiceLevelSchema.parse(q.spice_level) : undefined,
      });
      res.json(menu);
    } catch (err) {
      next(err);
    }
  });

  // Cart Routes
  app.get("/api/cart", authMiddleware, async (req, res, next) => {
    try {
      res.json({ cart: await viewCart(db, req.twiggyAuth!.user) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/cart/items", authMiddleware, async (req, res, next) => {
    try {
      const parsed = AddToCartInputSchema.parse(req.body);
      const cart = await addToCart(db, req.twiggyAuth!.user, parsed);
      res.status(201).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/cart/items/:dishId", authMiddleware, async (req, res, next) => {
    try {
      const parsed = UpdateCartItemInputSchema.parse({
        dish_id: req.params.dishId,
        quantity: req.body?.quantity,
      });
      const cart = await updateCartItem(db, req.twiggyAuth!.user, parsed);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart/items/:dishId", authMiddleware, async (req, res, next) => {
    try {
      const parsed = RemoveFromCartInputSchema.parse({ dish_id: req.params.dishId });
      const cart = await removeFromCart(db, req.twiggyAuth!.user, parsed.dish_id);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart", authMiddleware, async (req, res, next) => {
    try {
      res.json({ cart: await clearCart(db, req.twiggyAuth!.user) });
    } catch (err) {
      next(err);
    }
  });

  // Orders & Confirmation Flow Routes
  app.post("/api/orders/preview", authMiddleware, async (req, res, next) => {
    try {
      const parsed = PreviewOrderInputSchema.parse(req.body ?? {});
      const preview = await previewOrder(db, req.twiggyAuth!.user, parsed);
      res.json({ preview });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/confirmations/:id/approve", authMiddleware, async (req, res, next) => {
    try {
      const parsed = ApproveHighValueOrderSchema.parse({
        confirmation_id: req.params.id,
        approved_total_inr: req.body?.approved_total_inr,
      });
      const approval = await approveHighValueOrder(db, req.twiggyAuth!.user, parsed);
      res.json({ approval });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders", authMiddleware, async (req, res, next) => {
    try {
      const parsed = PlaceOrderInputSchema.parse(req.body ?? {});
      const order = await placeOrder(db, req.twiggyAuth!.user, parsed);
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders", authMiddleware, async (req, res, next) => {
    try {
      const orders = await listUserOrders(db, req.twiggyAuth!.user);
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders/:id", authMiddleware, async (req, res, next) => {
    try {
      const order = await trackOrder(db, req.twiggyAuth!.user, String(req.params.id));
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/:id/cancel", authMiddleware, async (req, res, next) => {
    try {
      const parsed = CancelOrderInputSchema.parse({
        order_id: req.params.id,
        reason: req.body?.reason,
      });
      const order = await cancelOrder(db, req.twiggyAuth!.user, parsed.order_id, parsed.reason);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  // G3: Live order tracking over SSE
  app.get("/api/orders/:id/stream", authMiddleware, async (req, res, next) => {
    try {
      const orderId = String(req.params.id);
      const initial = await trackOrder(db, req.twiggyAuth!.user, orderId);

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      let lastStatus = initial.status;
      res.write(`data: ${JSON.stringify({ type: "order_update", order: initial })}\n\n`);

      if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
        res.end();
        return;
      }

      const interval = setInterval(async () => {
        try {
          const current = await trackOrder(db, req.twiggyAuth!.user, orderId);
          if (current.status !== lastStatus) {
            lastStatus = current.status;
            res.write(`data: ${JSON.stringify({ type: "order_update", order: current })}\n\n`);
          } else {
            res.write(`: heartbeat\n\n`);
          }
          if (current.status === "DELIVERED" || current.status === "CANCELLED") {
            clearInterval(interval);
            res.end();
          }
        } catch {
          clearInterval(interval);
          res.end();
        }
      }, 3000);

      req.on("close", () => clearInterval(interval));
    } catch (err) {
      next(err);
    }
  });

  // G2: Preference Memory
  app.get("/api/preferences", authMiddleware, async (req, res, next) => {
    try {
      res.json({ preferences: await getUserPreferences(db, req.twiggyAuth!.user.id) });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/preferences", authMiddleware, async (req, res, next) => {
    try {
      await clearUserPreferences(db, req.twiggyAuth!.user.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Genie Agent Sessions & Streaming Chat (SSE)
  app.get("/api/genie/sessions", authMiddleware, async (req, res, next) => {
    try {
      const result = await db.query(
        `SELECT id, title, auth_state, pending_confirmation_id, preview_expires_at, hv_approved_at, created_at, updated_at
         FROM chat_sessions
         WHERE user_id = $1
         ORDER BY updated_at DESC
         LIMIT 25`,
        [req.twiggyAuth!.user.id],
      );
      res.json({ sessions: result.rows });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/genie/sessions/:id", authMiddleware, async (req, res, next) => {
    try {
      const sess = await db.query(
        `SELECT id, title, auth_state, pending_confirmation_id, preview_expires_at, hv_approved_at, created_at, updated_at
         FROM chat_sessions WHERE id = $1 AND user_id = $2`,
        [req.params.id, req.twiggyAuth!.user.id],
      );
      if (!sess.rows[0]) throw new TwiggyError("NOT_FOUND", "Chat session not found.", 404);
      const msgs = await db.query(
        "SELECT id, role, content, tool_traces_json, metadata_json, created_at FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC",
        [req.params.id],
      );
      res.json({ session: sess.rows[0], messages: msgs.rows });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/genie/chat", llmRateLimit, authMiddleware, async (req, res) => {
    const parsed = GenieChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Message is required." } });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const emit = (event: GenieStreamEvent) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };

    const fallbackPort = process.env.API_PORT ?? "4000";
    const resolvedMcpUrl =
      mcpLoopbackUrl?.() ??
      process.env.MCP_INTERNAL_URL ??
      `http://127.0.0.1:${fallbackPort}/mcp`;

    try {
      await runGenieChat({
        db,
        user: req.twiggyAuth!.user,
        bearerToken: req.rawBearerToken!,
        mcpUrl: resolvedMcpUrl,
        sessionId: parsed.data.sessionId,
        message: parsed.data.message,
        emit,
      });
    } catch (err) {
      emit({
        type: "error",
        code: isTwiggyError(err) ? err.code : "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Genie encountered an error.",
      });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // Latest Eval Report Endpoint (prefers real LLM Groq report, falls back to deterministic report)
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  app.get("/api/evals/latest", apiRateLimit, (_req, res) => {
    const candidates = [
      path.join(repoRoot, "eval-results/llm-groq/latest-results.json"),
      path.join(repoRoot, "eval-results/deterministic/latest-results.json"),
      path.join(repoRoot, "eval-results/latest-results.json"),
    ];
    const reportPath = candidates.find((p) => fs.existsSync(p));
    if (!reportPath) {
      res.json({ available: false, report: null });
      return;
    }
    try {
      const data = JSON.parse(fs.readFileSync(reportPath, "utf8"));
      res.json({ available: true, report: data });
    } catch {
      res.json({ available: false, report: null });
    }
  });

  // REAL REMOTE MCP SERVER: Streamable HTTP at /mcp with bearer token auth ONLY
  app.all("/mcp", mcpRateLimit, mcpAuthMiddleware, async (req, res) => {
    await handleMcpHttpRequest(db, req, res);
  });

  // 404 fallback
  app.use((_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Endpoint not found." } });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (isTwiggyError(err)) {
      res.status(err.statusCode).json(err.toJSON());
      return;
    }
    if (err && typeof err === "object" && "name" in err && err.name === "ZodError") {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          details: err,
        },
      });
      return;
    }
    console.error("[twiggy-api] Unhandled error:", err);
    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error.",
      },
    });
  });

  return app;
}
