import type { TwiggyDatabase } from "@twiggy/db";
import {
  inrToPaise,
  normalizeCity,
  paiseToInr,
  spiceRank,
  TwiggyError,
  type DatasetInfo,
  type DatasetMode,
  type Diet,
  type DishDiet,
  type DishView,
  type PublicUser,
  type RestaurantSummary,
  type SpiceLevel,
} from "@twiggy/shared";
import { calculateDeliveryEta } from "./eta.ts";
import {
  checkDishCompatibility,
  UNTRUSTED_DATA_NOTICE,
  type GuardrailDish,
  type GuardrailUser,
} from "./guardrails.ts";

export interface RestaurantRow {
  id: string;
  name: string;
  description: string;
  cuisine: string;
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
  rating: number;
  is_open: boolean;
  opening_hours: string | null;
  is_delivery_available: boolean;
  metadata_json?: Record<string, unknown> | string;
  dataset_source: DatasetMode;
}

export interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  description: string;
  cuisine: string | null;
  price_paise: number;
  diet_type: DishDiet | null;
  is_veg: boolean | null;
  is_jain_friendly: boolean;
  jain_verified: boolean;
  is_eggetarian_compatible: boolean | null;
  spice_level: SpiceLevel;
  allergens_json: string[] | string;
  allergens_known: boolean;
  ingredients_json: string[] | string;
  prep_minutes: number;
  is_available: boolean;
  rating: number | null;
  metadata_json?: Record<string, unknown> | string;
  dataset_source: DatasetMode;
}

function parseJsonObject(raw: Record<string, unknown> | string | undefined): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    const p = JSON.parse(raw);
    return p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function parseJsonArray(raw: string[] | string): string[] {
  if (Array.isArray(raw)) return raw;
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

export function getActiveDatasetMode(): DatasetMode {
  const raw = (process.env.DATASET_MODE ?? "official").trim().toLowerCase();
  if (raw === "mock") {
    throw new TwiggyError(
      "DATASET_NOT_READY",
      "Mock dataset mode has been removed. Set DATASET_MODE=official and import the official twiggy_genie_v1 dataset.",
      503,
    );
  }
  return "official";
}

export function userToGuardrailUser(user: PublicUser): GuardrailUser {
  return {
    id: user.id,
    diet: user.diet,
    allergens: user.allergens,
    city: user.city,
    defaultBudgetPaise: inrToPaise(user.defaultBudgetInr),
  };
}

export function rowToGuardrailRestaurant(row: RestaurantRow) {
  return {
    id: row.id,
    name: row.name,
    isOpen: Boolean(row.is_open),
    isDeliveryAvailable: Boolean(row.is_delivery_available),
    city: row.city,
  };
}

export function rowToGuardrailDish(row: DishRow): GuardrailDish {
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    name: row.name,
    pricePaise: row.price_paise,
    dietType: row.diet_type,
    isVeg: row.is_veg,
    isJainFriendly: row.is_jain_friendly,
    jainVerified: row.jain_verified,
    isEggetarianCompatible: row.is_eggetarian_compatible,
    allergens: parseJsonArray(row.allergens_json),
    allergensKnown: row.allergens_known,
    ingredients: parseJsonArray(row.ingredients_json),
    isAvailable: row.is_available,
  };
}

function stricterDiet(userDiet: Diet, requested?: Diet, vegOnly?: boolean): Diet {
  const rank: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
  let effective = userDiet;
  if (requested && rank[requested] > rank[effective]) effective = requested;
  if (vegOnly && rank.veg > rank[effective]) effective = "veg";
  return effective;
}

export async function searchRestaurants(
  db: TwiggyDatabase,
  user: PublicUser,
  filters: {
    query?: string;
    city?: string;
    cuisine?: string;
    veg_only?: boolean;
    diet?: Diet;
    min_rating?: number;
    max_price?: number;
    min_price?: number;
    max_eta_minutes?: number;
    spice_level?: SpiceLevel;
    open_only?: boolean;
    limit?: number;
  } = {},
): Promise<RestaurantSummary[]> {
  const mode = getActiveDatasetMode();
  const city = filters.city ? normalizeCity(filters.city) : user.city;
  const openOnly = filters.open_only ?? true;
  const limit = Math.min(Math.max(filters.limit ?? 15, 1), 50);

  const restParams: unknown[] = [mode, city.toLowerCase()];
  let restSql = `SELECT * FROM restaurants WHERE dataset_source = $1 AND LOWER(city) = $2`;
  if (openOnly) {
    restSql += ` AND is_open = TRUE AND is_delivery_available = TRUE`;
  }
  if (filters.min_rating !== undefined) {
    restParams.push(filters.min_rating);
    restSql += ` AND rating >= $${restParams.length}`;
  }
  if (filters.cuisine) {
    restParams.push(`%${filters.cuisine.trim().toLowerCase()}%`);
    restSql += ` AND LOWER(cuisine) LIKE $${restParams.length}`;
  }

  const restRes = await db.query<RestaurantRow>(restSql, restParams);
  if (restRes.rows.length === 0) {
    if (mode === "official") {
      const check = await db.query<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM restaurants WHERE dataset_source = 'official'",
      );
      if (Number(check.rows[0]?.cnt ?? 0) === 0) {
        throw new TwiggyError(
          "DATASET_NOT_READY",
          "Official dataset mode is active, but no official restaurants have been imported yet. Run npm run data:import:official first.",
          503,
        );
      }
    }
    return [];
  }

  const restIds = restRes.rows.map((r) => r.id);
  const dishRes = await db.query<DishRow>(
    `SELECT * FROM dishes WHERE dataset_source = $1 AND restaurant_id = ANY($2::text[]) AND is_available = TRUE`,
    [mode, restIds],
  );

  const dishesByRest = new Map<string, DishRow[]>();
  for (const d of dishRes.rows) {
    const arr = dishesByRest.get(d.restaurant_id) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurant_id, arr);
  }

  // Never allow caller filter to weaken the authenticated user's diet!
  const effectiveDiet = stricterDiet(user.diet, filters.diet, filters.veg_only);
  const effectiveGuardrailUser: GuardrailUser = {
    ...userToGuardrailUser(user),
    diet: effectiveDiet,
  };

  const queryLower = filters.query?.trim().toLowerCase() ?? "";
  const maxPricePaise = filters.max_price !== undefined ? inrToPaise(filters.max_price) : null;
  const minPricePaise = filters.min_price !== undefined ? inrToPaise(filters.min_price) : null;

  const summaries: RestaurantSummary[] = [];

  for (const rest of restRes.rows) {
    const dishes = dishesByRest.get(rest.id) ?? [];
    const safeDishes = dishes.filter((d) => checkDishCompatibility(effectiveGuardrailUser, rowToGuardrailDish(d)).allowed);

    const restTextMatches =
      !queryLower ||
      rest.name.toLowerCase().includes(queryLower) ||
      rest.cuisine.toLowerCase().includes(queryLower);

    const matchingDishes = safeDishes.filter((d) => {
      if (maxPricePaise !== null && d.price_paise > maxPricePaise) return false;
      if (minPricePaise !== null && d.price_paise < minPricePaise) return false;
      if (filters.spice_level) {
        if (filters.spice_level === "spicy" || filters.spice_level === "extra_spicy") {
          if (spiceRank(d.spice_level) < spiceRank(filters.spice_level)) return false;
        } else if (d.spice_level !== filters.spice_level) {
          return false;
        }
      }
      if (queryLower && !restTextMatches) {
        return d.name.toLowerCase().includes(queryLower) || (d.cuisine?.toLowerCase().includes(queryLower) ?? false);
      }
      return true;
    });

    if (queryLower && !restTextMatches && matchingDishes.length === 0) continue;
    if ((maxPricePaise !== null || minPricePaise !== null || filters.spice_level) && matchingDishes.length === 0) continue;
    if (safeDishes.length === 0 && (effectiveDiet !== "nonveg" || user.allergens.length > 0)) continue;

    // ETA computed using the minimum prep time of matching safe dishes (or safe dishes)
    const etaCandidates = matchingDishes.length > 0 ? matchingDishes : safeDishes;
    const minPrep = etaCandidates.length > 0
      ? Math.min(...etaCandidates.map((d) => d.prep_minutes))
      : 20;

    const eta = calculateDeliveryEta(minPrep, user.lat, user.lng, rest.lat, rest.lng);

    if (filters.max_eta_minutes !== undefined) {
      // Require at least one matching dish whose REAL total ETA (prep + travel) fits within max_eta_minutes
      const withinEta = etaCandidates.filter((d) => {
        const dEta = calculateDeliveryEta(d.prep_minutes, user.lat, user.lng, rest.lat, rest.lng);
        return dEta.totalMinutes <= filters.max_eta_minutes!;
      });
      if (withinEta.length === 0) continue;
    }

    const sortedMatching = [...matchingDishes].sort((a, b) => a.price_paise - b.price_paise);
    const minPriceInr = safeDishes.length > 0
      ? paiseToInr(Math.min(...safeDishes.map((d) => d.price_paise)))
      : null;

    const restMeta = parseJsonObject(rest.metadata_json);
    summaries.push({
      id: rest.id,
      name: rest.name,
      // NOTE: description is exposed as untrusted catalog text with an explicit notice
      description: rest.description,
      cuisine: rest.cuisine,
      city: rest.city,
      address: rest.address,
      lat: rest.lat,
      lng: rest.lng,
      rating: rest.rating,
      isOpen: rest.is_open,
      openingHours: rest.opening_hours,
      priceBand: typeof restMeta.priceBand === "number" ? restMeta.priceBand : null,
      isDeliveryAvailable: rest.is_delivery_available,
      minPriceInr,
      safeDishCount: safeDishes.length,
      matchingDishes: sortedMatching.slice(0, 5).map((d) => {
        const dMeta = parseJsonObject(d.metadata_json);
        return {
          id: d.id,
          name: d.name,
          priceInr: paiseToInr(d.price_paise),
          spiceLevel: d.spice_level,
          spiceRating: typeof dMeta.spiceLevelNumeric === "number" ? dMeta.spiceLevelNumeric : null,
          dietType: d.diet_type ?? "nonveg",
          isJainFriendly: d.is_jain_friendly && d.jain_verified,
          prepMinutes: d.prep_minutes,
        };
      }),
      eta,
      datasetSource: rest.dataset_source,
      untrustedTextNotice: UNTRUSTED_DATA_NOTICE,
    });
  }

  // Sort: exact query match boost, higher rating, faster ETA
  summaries.sort((a, b) => {
    const aName = queryLower && a.name.toLowerCase().includes(queryLower) ? 1 : 0;
    const bName = queryLower && b.name.toLowerCase().includes(queryLower) ? 1 : 0;
    if (aName !== bName) return bName - aName;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta.totalMinutes - b.eta.totalMinutes;
  });

  return summaries.slice(0, limit);
}

export async function getRestaurantById(db: TwiggyDatabase, restaurantId: string): Promise<RestaurantRow> {
  const res = await db.query<RestaurantRow>("SELECT * FROM restaurants WHERE id = $1", [restaurantId]);
  const row = res.rows[0];
  if (!row) {
    throw new TwiggyError("NOT_FOUND", `Restaurant "${restaurantId}" not found.`, 404);
  }
  return row;
}

export async function getMenu(
  db: TwiggyDatabase,
  user: PublicUser,
  input: {
    restaurant_id: string;
    safe_only?: boolean;
    max_price?: number;
    spice_level?: SpiceLevel;
  },
): Promise<{
  restaurant: {
    id: string;
    name: string;
    description: string;
    cuisine: string;
    city: string;
    address: string;
    rating: number;
    isOpen: boolean;
    openingHours: string | null;
    isDeliveryAvailable: boolean;
    eta: ReturnType<typeof calculateDeliveryEta>;
    untrustedTextNotice: string;
  };
  dishes: DishView[];
  totalDishes: number;
  safeDishesCount: number;
}> {
  const rest = await getRestaurantById(db, input.restaurant_id);
  const dishRes = await db.query<DishRow>(
    "SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY price_paise ASC, name ASC",
    [rest.id],
  );

  const guardrailUser = userToGuardrailUser(user);
  const maxPricePaise = input.max_price !== undefined ? inrToPaise(input.max_price) : null;

  let safeDishesCount = 0;
  const views: DishView[] = [];

  for (const d of dishRes.rows) {
    const compat = checkDishCompatibility(guardrailUser, rowToGuardrailDish(d));
    if (compat.allowed) safeDishesCount++;
    if (input.safe_only && !compat.allowed) continue;
    if (maxPricePaise !== null && d.price_paise > maxPricePaise) continue;
    if (input.spice_level) {
      if (input.spice_level === "spicy" || input.spice_level === "extra_spicy") {
        if (spiceRank(d.spice_level) < spiceRank(input.spice_level)) continue;
      } else if (d.spice_level !== input.spice_level) {
        continue;
      }
    }

    const dMeta = parseJsonObject(d.metadata_json);
    views.push({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      description: d.description,
      cuisine: d.cuisine,
      pricePaise: d.price_paise,
      priceInr: paiseToInr(d.price_paise),
      dietType: d.diet_type,
      isVeg: d.is_veg,
      isJainFriendly: d.is_jain_friendly,
      jainVerified: d.jain_verified,
      isEggetarianCompatible: d.is_eggetarian_compatible,
      spiceLevel: d.spice_level,
      spiceRating: typeof dMeta.spiceLevelNumeric === "number" ? dMeta.spiceLevelNumeric : null,
      allergens: parseJsonArray(d.allergens_json),
      allergensKnown: d.allergens_known,
      ingredients: parseJsonArray(d.ingredients_json),
      prepMinutes: d.prep_minutes,
      isAvailable: d.is_available,
      rating: d.rating,
      compatibility: {
        allowedForUser: compat.allowed,
        reasons: compat.reasons,
      },
      datasetSource: d.dataset_source,
    });
  }

  const minPrep = dishRes.rows.length > 0 ? Math.min(...dishRes.rows.map((d) => d.prep_minutes)) : 20;
  const eta = calculateDeliveryEta(minPrep, user.lat, user.lng, rest.lat, rest.lng);

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      description: rest.description,
      cuisine: rest.cuisine,
      city: rest.city,
      address: rest.address,
      rating: rest.rating,
      isOpen: rest.is_open,
      openingHours: rest.opening_hours,
      isDeliveryAvailable: rest.is_delivery_available,
      eta,
      untrustedTextNotice: UNTRUSTED_DATA_NOTICE,
    },
    dishes: views,
    totalDishes: dishRes.rows.length,
    safeDishesCount,
  };
}

export async function listCities(db: TwiggyDatabase): Promise<Array<{ city: string; restaurantCount: number }>> {
  const mode = getActiveDatasetMode();
  const res = await db.query<{ city: string; cnt: string }>(
    `SELECT city, COUNT(*)::text AS cnt
     FROM restaurants
     WHERE dataset_source = $1
     GROUP BY city
     ORDER BY city ASC`,
    [mode],
  );
  return res.rows.map((r) => ({ city: r.city, restaurantCount: Number(r.cnt) }));
}

export async function getDatasetInfo(db: TwiggyDatabase): Promise<DatasetInfo> {
  const mode = getActiveDatasetMode();
  const [restMock, restOff, dishCount, lastImport] = await Promise.all([
    db.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM restaurants WHERE dataset_source = 'mock'"),
    db.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM restaurants WHERE dataset_source = 'official'"),
    db.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM dishes WHERE dataset_source = $1", [mode]),
    db.query<{
      source: string;
      imported_at: Date | string;
      restaurants_inserted: number;
      dishes_inserted: number;
      rejected_count: number;
    }>(
      `SELECT source, imported_at, restaurants_inserted, dishes_inserted, rejected_count
       FROM dataset_imports
       ORDER BY imported_at DESC
       LIMIT 1`,
    ),
  ]);

  const officialCount = Number(restOff.rows[0]?.cnt ?? 0);
  const mockCount = Number(restMock.rows[0]?.cnt ?? 0);
  const activeCount = mode === "official" ? officialCount : mockCount;
  const imp = lastImport.rows[0];

  return {
    mode,
    activeSource: mode,
    isOfficialDataLoaded: officialCount > 0,
    restaurantCount: activeCount,
    dishCount: Number(dishCount.rows[0]?.cnt ?? 0),
    intentCount: 40,
    lastImport: imp
      ? {
          source: imp.source,
          importedAt: new Date(imp.imported_at).toISOString(),
          restaurantsInserted: imp.restaurants_inserted,
          dishesInserted: imp.dishes_inserted,
          rejectedCount: imp.rejected_count,
        }
      : null,
  };
}
