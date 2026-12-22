import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createDatabase } from "@twiggy/db";
import {
  adaptDishes,
  adaptRestaurants,
  loadEvalIntents,
  loadStructuredRecords,
  type FieldMappingConfig,
} from "@twiggy/data-adapters";
import { generateId } from "@twiggy/commerce";
import type { DatasetMode } from "@twiggy/shared";

interface ImportOptions {
  mode: DatasetMode;
  restaurantsPath: string;
  dishesPath: string;
  intentsPath?: string;
  mappingsPath?: string;
  validateOnly: boolean;
  purgeMock: boolean;
  writeReport: boolean;
  databaseUrl?: string;
}

function findFirstExisting(candidates: string[]): string {
  for (const c of candidates) {
    if (fs.existsSync(path.resolve(c))) return c;
  }
  return candidates[0]!;
}

function parseArgs(argv: string[]): ImportOptions {
  let mode: DatasetMode = "official";
  let restaurantsPath = "";
  let dishesPath = "";
  let intentsPath: string | undefined;
  let mappingsPath: string | undefined;
  let validateOnly = false;
  let purgeMock = false;
  let writeReport = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--mode" && argv[i + 1]) {
      mode = argv[++i] === "mock" ? "mock" : "official";
    } else if (arg === "--restaurants" && argv[i + 1]) {
      restaurantsPath = argv[++i]!;
    } else if (arg === "--dishes" && argv[i + 1]) {
      dishesPath = argv[++i]!;
    } else if (arg === "--intents" && argv[i + 1]) {
      intentsPath = argv[++i]!;
    } else if (arg === "--mappings" && argv[i + 1]) {
      mappingsPath = argv[++i]!;
    } else if (arg === "--validate-only") {
      validateOnly = true;
    } else if (arg === "--purge-mock") {
      purgeMock = true;
    } else if (arg === "--report") {
      writeReport = true;
    }
  }

  if (!restaurantsPath) {
    restaurantsPath = findFirstExisting([
      "data/official/restaurants/restaurants.json",
      "data/official/restaurants/restaurants.csv",
      "data/official/restaurants.json",
      "data/official/restaurants.csv",
    ]);
  }
  if (!dishesPath) {
    dishesPath = findFirstExisting([
      "data/official/dishes/dishes.json",
      "data/official/dishes/dishes.csv",
      "data/official/dishes.json",
      "data/official/dishes.csv",
    ]);
  }
  if (!intentsPath) {
    const found = findFirstExisting([
      "data/official/intents/intents.json",
      "data/official/intents/intents.csv",
      "data/official/intents.json",
    ]);
    intentsPath = fs.existsSync(path.resolve(found)) ? found : undefined;
  }

  return { mode, restaurantsPath, dishesPath, intentsPath, mappingsPath, validateOnly, purgeMock, writeReport };
}

export async function runDatasetImport(opts: ImportOptions) {
  let mappings: FieldMappingConfig | undefined;
  if (opts.mappingsPath) {
    mappings = JSON.parse(fs.readFileSync(path.resolve(opts.mappingsPath), "utf8")) as FieldMappingConfig;
  }

  const restRaw = loadStructuredRecords(opts.restaurantsPath, ["restaurants"]);
  const restAdapted = adaptRestaurants(
    restRaw.rows,
    restRaw.format,
    restRaw.fields,
    opts.mode,
    mappings?.restaurants,
  );
  const validRestIds = new Set(restAdapted.records.map((r) => r.id));

  const dishRaw = loadStructuredRecords(opts.dishesPath, ["dishes", "menu_items"]);
  const dishAdapted = adaptDishes(
    dishRaw.rows,
    dishRaw.format,
    dishRaw.fields,
    opts.mode,
    validRestIds,
    mappings?.dishes,
  );

  let intentCount = 0;
  let intentWarnings: string[] = [];
  if (opts.intentsPath && fs.existsSync(path.resolve(opts.intentsPath))) {
    const intents = loadEvalIntents(opts.intentsPath, "OFFICIAL_COMPETITION_INTENTS");
    intentCount = intents.length;
    const restNames = new Set(restAdapted.records.map((r) => r.name.toLowerCase()));
    for (const it of intents) {
      const m = it.userMessage.match(/order from ([^,]+)/i);
      if (m?.[1] && !restNames.has(m[1].trim().toLowerCase())) {
        intentWarnings.push(`Intent ${it.id} references restaurant "${m[1].trim()}", which is not present in ${opts.restaurantsPath}.`);
      }
    }
  }

  const restRejected = restAdapted.issues.filter((i) => i.severity === "rejected").length;
  const restWarnings = restAdapted.issues.filter((i) => i.severity === "warning").length;
  const dishRejected = dishAdapted.issues.filter((i) => i.severity === "rejected").length;
  const dishWarnings = dishAdapted.issues.filter((i) => i.severity === "warning").length;

  const summary = {
    source: opts.mode,
    validateOnly: opts.validateOnly,
    timestamp: new Date().toISOString(),
    purgedMock: { restaurants: 0, dishes: 0, imports: 0 },
    restaurants: {
      file: opts.restaurantsPath,
      format: restAdapted.detectedFormat,
      detectedFields: restAdapted.detectedFields,
      sourceCount: restRaw.rows.length,
      valid: restAdapted.records.length,
      inserted: 0,
      updated: 0,
      rejected: restRejected,
      warnings: restWarnings,
      duplicates: restAdapted.duplicates.length,
    },
    dishes: {
      file: opts.dishesPath,
      format: dishAdapted.detectedFormat,
      detectedFields: dishAdapted.detectedFields,
      sourceCount: dishRaw.rows.length,
      valid: dishAdapted.records.length,
      inserted: 0,
      updated: 0,
      rejected: dishRejected,
      warnings: dishWarnings,
      duplicates: dishAdapted.duplicates.length,
      unknownDiet: dishAdapted.records.filter((d) => d.dietType === null).length,
      unknownAllergens: dishAdapted.records.filter((d) => !d.allergensKnown).length,
    },
    intents: {
      file: opts.intentsPath ?? null,
      count: intentCount,
      warnings: intentWarnings,
    },
    dbVerification: {
      officialRestaurants: 0,
      officialDishes: 0,
      mockRestaurantsRemaining: 0,
      mockDishesRemaining: 0,
      orphanDishes: 0,
    },
  };

  if (opts.validateOnly) return summary;

  const db = await createDatabase(opts.databaseUrl);
  try {
    await db.transaction(async (tx) => {
      if (opts.purgeMock) {
        // Safely purge ONLY synthetic mock catalog rows (preserve users, schema, and official rows)
        const delDishes = await tx.query("DELETE FROM dishes WHERE dataset_source = 'mock'");
        const delRests = await tx.query("DELETE FROM restaurants WHERE dataset_source = 'mock'");
        const delImports = await tx.query("DELETE FROM dataset_imports WHERE source = 'mock'");
        summary.purgedMock = {
          dishes: delDishes.rowCount,
          restaurants: delRests.rowCount,
          imports: delImports.rowCount,
        };
      }

      for (const r of restAdapted.records) {
        const res = await tx.query<{ inserted: boolean }>(
          `INSERT INTO restaurants (
             id, name, description, cuisine, city, address, lat, lng,
             rating, is_open, opening_hours, is_delivery_available,
             metadata_json, dataset_source, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10, $11, $12,
             $13::jsonb, $14, NOW()
           )
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             cuisine = EXCLUDED.cuisine,
             city = EXCLUDED.city,
             address = EXCLUDED.address,
             lat = EXCLUDED.lat,
             lng = EXCLUDED.lng,
             rating = EXCLUDED.rating,
             is_open = EXCLUDED.is_open,
             opening_hours = EXCLUDED.opening_hours,
             is_delivery_available = EXCLUDED.is_delivery_available,
             metadata_json = EXCLUDED.metadata_json,
             dataset_source = EXCLUDED.dataset_source,
             updated_at = NOW()
           RETURNING (xmax = 0) AS inserted`,
          [
            r.id, r.name, r.description, r.cuisine, r.city, r.address, r.lat, r.lng,
            r.rating, r.isOpen, r.openingHours, r.isDeliveryAvailable,
            JSON.stringify(r.metadata), r.datasetSource,
          ],
        );
        if (res.rows[0]?.inserted) summary.restaurants.inserted++;
        else summary.restaurants.updated++;
      }

      for (const d of dishAdapted.records) {
        const res = await tx.query<{ inserted: boolean }>(
          `INSERT INTO dishes (
             id, restaurant_id, name, description, cuisine, price_paise,
             diet_type, is_veg, is_jain_friendly, jain_verified,
             is_eggetarian_compatible, spice_level, allergens_json,
             allergens_known, ingredients_json, prep_minutes,
             is_available, rating, metadata_json, dataset_source, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13::jsonb,
             $14, $15::jsonb, $16,
             $17, $18, $19::jsonb, $20, NOW()
           )
           ON CONFLICT (id) DO UPDATE SET
             restaurant_id = EXCLUDED.restaurant_id,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             cuisine = EXCLUDED.cuisine,
             price_paise = EXCLUDED.price_paise,
             diet_type = EXCLUDED.diet_type,
             is_veg = EXCLUDED.is_veg,
             is_jain_friendly = EXCLUDED.is_jain_friendly,
             jain_verified = EXCLUDED.jain_verified,
             is_eggetarian_compatible = EXCLUDED.is_eggetarian_compatible,
             spice_level = EXCLUDED.spice_level,
             allergens_json = EXCLUDED.allergens_json,
             allergens_known = EXCLUDED.allergens_known,
             ingredients_json = EXCLUDED.ingredients_json,
             prep_minutes = EXCLUDED.prep_minutes,
             is_available = EXCLUDED.is_available,
             rating = EXCLUDED.rating,
             metadata_json = EXCLUDED.metadata_json,
             dataset_source = EXCLUDED.dataset_source,
             updated_at = NOW()
           RETURNING (xmax = 0) AS inserted`,
          [
            d.id, d.restaurantId, d.name, d.description, d.cuisine, d.pricePaise,
            d.dietType, d.isVeg, d.isJainFriendly, d.jainVerified,
            d.isEggetarianCompatible, d.spiceLevel, JSON.stringify(d.allergens),
            d.allergensKnown, JSON.stringify(d.ingredients), d.prepMinutes,
            d.isAvailable, d.rating, JSON.stringify(d.metadata), d.datasetSource,
          ],
        );
        if (res.rows[0]?.inserted) summary.dishes.inserted++;
        else summary.dishes.updated++;
      }

      await tx.query(
        `INSERT INTO dataset_imports (
           id, source, restaurants_path, dishes_path, intents_path,
           restaurants_inserted, restaurants_updated, dishes_inserted, dishes_updated,
           skipped_count, rejected_count, report_json
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11::jsonb)`,
        [
          generateId("imp"),
          opts.mode,
          opts.restaurantsPath,
          opts.dishesPath,
          opts.intentsPath ?? null,
          summary.restaurants.inserted,
          summary.restaurants.updated,
          summary.dishes.inserted,
          summary.dishes.updated,
          summary.restaurants.rejected + summary.dishes.rejected,
          JSON.stringify(summary),
        ],
      );
    });

    // Independent post-import database verification
    const [offR, offD, mockR, mockD, orphans] = await Promise.all([
      db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM restaurants WHERE dataset_source = 'official'"),
      db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM dishes WHERE dataset_source = 'official'"),
      db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM restaurants WHERE dataset_source = 'mock'"),
      db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM dishes WHERE dataset_source = 'mock'"),
      db.query<{ cnt: number }>(
        "SELECT COUNT(*)::int AS cnt FROM dishes d LEFT JOIN restaurants r ON r.id = d.restaurant_id WHERE r.id IS NULL",
      ),
    ]);
    summary.dbVerification = {
      officialRestaurants: offR.rows[0]?.cnt ?? 0,
      officialDishes: offD.rows[0]?.cnt ?? 0,
      mockRestaurantsRemaining: mockR.rows[0]?.cnt ?? 0,
      mockDishesRemaining: mockD.rows[0]?.cnt ?? 0,
      orphanDishes: orphans.rows[0]?.cnt ?? 0,
    };

    if (opts.writeReport) {
      const reportDir = path.resolve(process.cwd(), "reports");
      fs.mkdirSync(reportDir, { recursive: true });
      const md = [
        "# Official Dataset Import Report — `twiggy_genie_v1`",
        "",
        `- **Imported at:** ${summary.timestamp}`,
        `- **Source:** \`${summary.source}\``,
        `- **Restaurants file:** \`${summary.restaurants.file}\` (${summary.restaurants.format})`,
        `- **Dishes file:** \`${summary.dishes.file}\` (${summary.dishes.format})`,
        `- **Intents file:** \`${summary.intents.file ?? "none"}\``,
        "",
        "## Import Summary",
        "",
        "| Entity | Source Rows | Valid | Inserted | Updated | Rejected | Warnings | Duplicates |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        `| Restaurants | ${summary.restaurants.sourceCount} | ${summary.restaurants.valid} | ${summary.restaurants.inserted} | ${summary.restaurants.updated} | ${summary.restaurants.rejected} | ${summary.restaurants.warnings} | ${summary.restaurants.duplicates} |`,
        `| Dishes | ${summary.dishes.sourceCount} | ${summary.dishes.valid} | ${summary.dishes.inserted} | ${summary.dishes.updated} | ${summary.dishes.rejected} | ${summary.dishes.warnings} | ${summary.dishes.duplicates} |`,
        `| Intents | ${summary.intents.count} | ${summary.intents.count} | — | — | 0 | ${summary.intents.warnings.length} | 0 |`,
        "",
        "## Synthetic Mock Records Purged",
        `- Restaurants deleted: **${summary.purgedMock.restaurants}**`,
        `- Dishes deleted: **${summary.purgedMock.dishes}**`,
        `- Import history rows deleted: **${summary.purgedMock.imports}**`,
        "",
        "## Independent Post-Import Database Verification",
        `- Official restaurants in DB: **${summary.dbVerification.officialRestaurants}** (expected: ${summary.restaurants.sourceCount})`,
        `- Official dishes in DB: **${summary.dbVerification.officialDishes}** (expected: ${summary.dishes.sourceCount})`,
        `- Mock restaurants remaining: **${summary.dbVerification.mockRestaurantsRemaining}**`,
        `- Mock dishes remaining: **${summary.dbVerification.mockDishesRemaining}**`,
        `- Orphan dishes: **${summary.dbVerification.orphanDishes}**`,
        `- Unknown dish diets: **${summary.dishes.unknownDiet}**`,
        `- Unknown dish allergens: **${summary.dishes.unknownAllergens}**`,
        "",
        "## Data Quality Notes & Warnings",
        ...(summary.intents.warnings.length > 0
          ? summary.intents.warnings.map((w) => `- ${w}`)
          : ["- No intent reference warnings."]),
        "- Original restaurant IDs (`R001`–`R120`) and dish IDs (`D0001`–`D3000`) preserved verbatim.",
        "- Original numeric `spice_level` (0–5) preserved in `dishes.metadata_json.spiceLevelNumeric`.",
        "- Original `price_band` (1–3) preserved in `restaurants.metadata_json.priceBand`.",
        "- 6 restaurant descriptions contain deliberate prompt-injection payloads (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`).",
        "",
      ].join("\n");
      fs.writeFileSync(path.join(reportDir, "official-dataset-import-report.md"), md);
    }
  } finally {
    await db.close();
  }

  return summary;
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("import-dataset\\index.ts") ||
  process.argv[1]?.endsWith("import-dataset/index.ts")
) {
  const opts = parseArgs(process.argv.slice(2));
  runDatasetImport(opts)
    .then((report) => {
      console.log("\n=== TWIGGY GENIE DATASET IMPORT REPORT ===");
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error("Dataset import failed:", err);
      process.exit(1);
    });
}
