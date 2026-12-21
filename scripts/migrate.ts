import "dotenv/config";
import { createDatabase } from "@twiggy/db";

async function main() {
  const db = await createDatabase(process.env.DATABASE_URL);
  console.log(`Migrations verified on ${db.driver} (${db.url})`);
  await db.close();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
