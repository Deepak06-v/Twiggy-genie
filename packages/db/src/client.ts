import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const { Pool } = pg;

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface TwiggyDatabase extends DbExecutor {
  driver: "postgres" | "pglite";
  url: string;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const DB_SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(DB_SRC_DIR, "migrations");
const REPO_ROOT = path.resolve(DB_SRC_DIR, "../../..");

export async function createDatabase(databaseUrl?: string): Promise<TwiggyDatabase> {
  const url = (databaseUrl ?? process.env.DATABASE_URL ?? "pglite://./data/twiggy-pgdata").trim();
  const isPostgres = url.startsWith("postgres://") || url.startsWith("postgresql://");

  if (isPostgres) {
    const pool = new Pool({ connectionString: url, max: 15 });
    const db: TwiggyDatabase = {
      driver: "postgres",
      url: maskUrl(url),
      async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
        const res = await pool.query(sql, params as unknown[] | undefined);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async transaction<T>(fn: (tx: DbExecutor) => Promise<T>) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const tx: DbExecutor = {
            async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
              const res = await client.query(sql, params as unknown[] | undefined);
              return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
            },
            async exec(sql: string) {
              await client.query(sql);
            },
          };
          const out = await fn(tx);
          await client.query("COMMIT");
          return out;
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
    await runMigrations(db);
    return db;
  }

  // Embedded real PostgreSQL via PGlite
  let dataDir: string | undefined;
  if (url === "pglite://memory" || url === ":memory:") {
    dataDir = undefined;
  } else if (url.startsWith("pglite://")) {
    const rawPath = url.slice("pglite://".length);
    dataDir = path.isAbsolute(rawPath) ? rawPath : path.resolve(REPO_ROOT, rawPath);
    fs.mkdirSync(dataDir, { recursive: true });
  } else {
    throw new Error(`Unsupported DATABASE_URL scheme: ${maskUrl(url)}. Use postgresql://... or pglite://...`);
  }

  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  await client.waitReady;

  const db: TwiggyDatabase = {
    driver: "pglite",
    url: dataDir ? `pglite://${dataDir}` : "pglite://memory",
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await client.query<T>(sql, params as unknown[] | undefined);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql: string) {
      await client.exec(sql);
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>) {
      return await client.transaction(async (pgTx) => {
        const tx: DbExecutor = {
          async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
            const res = await pgTx.query<R>(sql, params as unknown[] | undefined);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
          async exec(sql: string) {
            await pgTx.exec(sql);
          },
        };
        return await fn(tx);
      });
    },
    async close() {
      await client.close();
    },
  };

  await runMigrations(db);
  return db;
}

export async function runMigrations(db: TwiggyDatabase): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const existing = await db.query<{ id: string }>(
      "SELECT id FROM schema_migrations WHERE id = $1",
      [file],
    );
    if (existing.rows.length > 0) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    await db.exec(sql);
    await db.query("INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING", [file]);
    applied.push(file);
  }
  return applied;
}

function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.toString();
  } catch {
    return url;
  }
}
