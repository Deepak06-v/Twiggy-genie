import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import http from "node:http";
import { advanceEligibleOrders } from "@twiggy/commerce";
import { adaptDishes, adaptRestaurants, loadStructuredRecords } from "@twiggy/data-adapters";
import { createDatabase, type TwiggyDatabase } from "@twiggy/db";
import { createApp } from "./app.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: path.join(REPO_ROOT, ".env") });

async function ensureOfficialDatasetSeeded(db: TwiggyDatabase): Promise<void> {
  const [restCountRes, dishCountRes] = await Promise.all([
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM restaurants WHERE dataset_source = 'official'"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM dishes WHERE dataset_source = 'official'"),
  ]);
  const restCount = restCountRes.rows[0]?.cnt ?? 0;
  const dishCount = dishCountRes.rows[0]?.cnt ?? 0;
  if (restCount >= 120 && dishCount >= 3000) {
    console.log(`[startup] Official dataset ready: ${restCount} restaurants, ${dishCount} dishes.`);
    return;
  }

  const restPath = path.join(REPO_ROOT, "data/official/restaurants/restaurants.json");
  const dishPath = path.join(REPO_ROOT, "data/official/dishes/dishes.json");
  if (!fs.existsSync(restPath) || !fs.existsSync(dishPath)) {
    throw new Error(
      `Official dataset files missing (${restPath} / ${dishPath}). Cannot initialize empty database.`,
    );
  }

  console.log(`[startup] Seeding official twiggy_genie_v1 dataset (current: ${restCount} restaurants, ${dishCount} dishes)...`);
  const restRaw = loadStructuredRecords(restPath, ["restaurants"]);
  const restAdapted = adaptRestaurants(restRaw.rows, restRaw.format, restRaw.fields, "official");
  const validIds = new Set(restAdapted.records.map((r) => r.id));

  const dishRaw = loadStructuredRecords(dishPath, ["dishes"]);
  const dishAdapted = adaptDishes(dishRaw.rows, dishRaw.format, dishRaw.fields, "official", validIds);

  await db.transaction(async (tx) => {
    for (const r of restAdapted.records) {
      await tx.query(
        `INSERT INTO restaurants (
           id, name, description, cuisine, city, address, lat, lng,
           rating, is_open, opening_hours, is_delivery_available,
           metadata_json, dataset_source, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,'official',NOW())
         ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.name, r.description, r.cuisine, r.city, r.address, r.lat, r.lng,
          r.rating, r.isOpen, r.openingHours, r.isDeliveryAvailable,
          JSON.stringify(r.metadata),
        ],
      );
    }
    for (const d of dishAdapted.records) {
      await tx.query(
        `INSERT INTO dishes (
           id, restaurant_id, name, description, cuisine, price_paise,
           diet_type, is_veg, is_jain_friendly, jain_verified,
           is_eggetarian_compatible, spice_level, allergens_json,
           allergens_known, ingredients_json, prep_minutes,
           is_available, rating, metadata_json, dataset_source, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15::jsonb,$16,$17,$18,$19::jsonb,'official',NOW())
         ON CONFLICT (id) DO NOTHING`,
        [
          d.id, d.restaurantId, d.name, d.description, d.cuisine, d.pricePaise,
          d.dietType, d.isVeg, d.isJainFriendly, d.jainVerified,
          d.isEggetarianCompatible, d.spiceLevel, JSON.stringify(d.allergens),
          d.allergensKnown, JSON.stringify(d.ingredients), d.prepMinutes,
          d.isAvailable, d.rating, JSON.stringify(d.metadata),
        ],
      );
    }
  });

  const [finalR, finalD] = await Promise.all([
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM restaurants WHERE dataset_source = 'official'"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM dishes WHERE dataset_source = 'official'"),
  ]);
  console.log(`[startup] Official dataset initialized: ${finalR.rows[0]?.cnt ?? 0} restaurants, ${finalD.rows[0]?.cnt ?? 0} dishes.`);
}

async function main() {
  const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
  const db = await createDatabase(process.env.DATABASE_URL);
  await ensureOfficialDatasetSeeded(db);

  const server = http.createServer();
  const app = createApp({
    db,
    mcpLoopbackUrl: () => `http://127.0.0.1:${port}/mcp`,
  });
  server.on("request", app);

  // Background Order Lifecycle Simulator (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED)
  const intervalSec = Number(process.env.ORDER_SIMULATOR_INTERVAL_SECONDS ?? 5);
  let simTimer: NodeJS.Timeout | undefined;
  if (Number.isFinite(intervalSec) && intervalSec > 0) {
    simTimer = setInterval(() => {
      void advanceEligibleOrders(db).catch((err) => {
        console.error("[simulator] Error advancing orders:", err);
      });
    }, intervalSec * 1000);
    simTimer.unref();
  }

  server.listen(port, "0.0.0.0", () => {
    console.log(`\n🚀 Twiggy Genie API + MCP Server listening on 0.0.0.0:${port}`);
    console.log(`   - Health:          /health`);
    console.log(`   - Eval Token API:  POST /api/eval/token`);
    console.log(`   - Remote MCP:      /mcp (Streamable HTTP + Bearer)`);
    console.log(`   - Database driver: ${db.driver}`);
    console.log(`   - Dataset mode:    ${process.env.DATASET_MODE ?? "official"}`);
    console.log(`   - LLM provider:    ${process.env.LLM_API_KEY ? `${process.env.LLM_PROVIDER ?? "groq"} (${process.env.LLM_MODEL ?? "openai/gpt-oss-120b"})` : "deterministic-fallback"}`);
  });

  const shutdown = async () => {
    if (simTimer) clearInterval(simTimer);
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error("Failed to start Twiggy Genie API:", err);
  process.exit(1);
});
