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
  databaseUrl?: string;
}

function parseArgs(argv: string[]): ImportOptions {
  let mode: DatasetMode = (process.env.DATASET_MODE === "official" ? "official" : "mock");
  let restaurantsPath = "";
  let dishesPath = "";
  let intentsPath: string | undefined;
  let mappingsPath: string | undefined;
  let validateOnly = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--mode" && argv[i + 1]) {
      mode = argv[++i] === "official" ? "official" : "mock";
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
    }
  }

  if (!restaurantsPath) {
    restaurantsPath = mode === "official"
      ? findFirstExisting(["data/official/restaurants.json", "data/official/restaurants.csv"])
      : "data/mock/restaurants.json";
  }
  if (!dishesPath) {
    dishesPath = mode === "official"
      ? findFirstExisting(["data/official/dishes.json", "data/official/dishes.csv"])
      : "data/mock/dishes.json";
  }
  if (!intentsPath) {
    intentsPath = mode === "official"
      ? findFirstExisting(["data/official/intents.json", "data/official/intents.csv"]) || undefined
      : "data/mock/intents.json";
  }

  return { mode, restaurantsPath, dishesPath, intentsPath, mappingsPath, validateOnly };
}

function findFirstExisting(candidates: string[]): string {
  for (const c of candidates) {
    if (fs.existsSync(path.resolve(c))) return c;
  }
  return candidates[0]!;
}

export async function runDatasetImport(opts: ImportOptions) {
  let mappings: FieldMappingConfig | undefined;
  if (opts.mappingsPath) {
    const raw = fs.readFileSync(path.resolve(opts.mappingsPath), "utf8");
    mappings = JSON.parse(raw) as FieldMappingConfig;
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
  if (opts.intentsPath && fs.existsSync(path.resolve(opts.intentsPath))) {
    const intents = loadEvalIntents(
      opts.intentsPath,
      opts.mode === "official" ? "OFFICIAL_COMPETITION_INTENTS" : "MOCK_DEVELOPMENT_INTENTS",
    );
    intentCount = intents.length;
  }

  const restRejected = restAdapted.issues.filter((i) => i.severity === "rejected").length;
  const restWarnings = restAdapted.issues.filter((i) => i.severity === "warning").length;
  const dishRejected = dishAdapted.issues.filter((i) => i.severity === "rejected").length;
  const dishWarnings = dishAdapted.issues.filter((i) => i.severity === "warning").length;

  const summary = {
    source: opts.mode,
    validateOnly: opts.validateOnly,
    restaurants: {
      file: opts.restaurantsPath,
      format: restAdapted.detectedFormat,
      detectedFields: restAdapted.detectedFields,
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
      valid: dishAdapted.records.length,
      inserted: 0,
      updated: 0,
      rejected: dishRejected,
      warnings: dishWarnings,
      duplicates: dishAdapted.duplicates.length,
    },
    intents: {
      file: opts.intentsPath ?? null,
      count: intentCount,
    },
  };

  if (opts.validateOnly) {
    return summary;
  }

  const db = await createDatabase(opts.databaseUrl);
  try {
    await db.transaction(async (tx) => {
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
  } finally {
    await db.close();
  }

  return summary;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` || process.argv[1]?.endsWith("import-dataset\\index.ts") || process.argv[1]?.endsWith("import-dataset/index.ts")) {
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
