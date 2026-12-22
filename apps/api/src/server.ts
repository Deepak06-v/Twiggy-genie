import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import http from "node:http";
import { advanceEligibleOrders } from "@twiggy/commerce";
import { createDatabase } from "@twiggy/db";
import { createApp } from "./app.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: path.join(REPO_ROOT, ".env") });

async function main() {
  const port = Number(process.env.API_PORT ?? 4000);
  const db = await createDatabase(process.env.DATABASE_URL);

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
    console.log(`\n🚀 Twiggy Genie API + MCP Server listening on http://localhost:${port}`);
    console.log(`   - Health:          http://localhost:${port}/health`);
    console.log(`   - Eval Token API:  POST http://localhost:${port}/api/eval/token`);
    console.log(`   - Remote MCP:      http://localhost:${port}/mcp (Streamable HTTP + Bearer)`);
    console.log(`   - Database driver: ${db.driver}`);
    console.log(`   - Dataset mode:    ${process.env.DATASET_MODE ?? "official"}`);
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
