import type { DbExecutor } from "@twiggy/db";
import type { SpiceLevel, UserPreferenceSummary } from "@twiggy/shared";

interface PrefRow {
  user_id: string;
  favorite_restaurants_json: Array<{ restaurantId: string; name: string; orderCount: number }> | string;
  favorite_dishes_json: Array<{ dishId: string; name: string; restaurantName: string; count: number }> | string;
  preferred_cuisines_json: Array<{ cuisine: string; count: number }> | string;
  preferred_spice_level: SpiceLevel | null;
  total_orders: number;
}

function parseJson<T>(raw: T | string, fallback: T): T {
  if (typeof raw !== "string") return raw ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getUserPreferences(db: DbExecutor, userId: string): Promise<UserPreferenceSummary> {
  const res = await db.query<PrefRow>("SELECT * FROM user_preferences WHERE user_id = $1", [userId]);
  const row = res.rows[0];
  if (!row) {
    return {
      favoriteRestaurants: [],
      favoriteDishes: [],
      preferredCuisines: [],
      preferredSpiceLevel: null,
      totalOrders: 0,
    };
  }
  return {
    favoriteRestaurants: parseJson(row.favorite_restaurants_json, []),
    favoriteDishes: parseJson(row.favorite_dishes_json, []),
    preferredCuisines: parseJson(row.preferred_cuisines_json, []),
    preferredSpiceLevel: row.preferred_spice_level,
    totalOrders: row.total_orders,
  };
}

export async function recordOrderPreferences(
  db: DbExecutor,
  userId: string,
  restaurant: { id: string; name: string; cuisine: string },
  items: Array<{ dishId: string; name: string; quantity: number; spiceLevel?: SpiceLevel }>,
): Promise<void> {
  const current = await getUserPreferences(db, userId);

  const restMap = new Map(current.favoriteRestaurants.map((r) => [r.restaurantId, { ...r }]));
  const prevRest = restMap.get(restaurant.id);
  restMap.set(restaurant.id, {
    restaurantId: restaurant.id,
    name: restaurant.name,
    orderCount: (prevRest?.orderCount ?? 0) + 1,
  });

  const dishMap = new Map(current.favoriteDishes.map((d) => [d.dishId, { ...d }]));
  for (const item of items) {
    const prev = dishMap.get(item.dishId);
    dishMap.set(item.dishId, {
      dishId: item.dishId,
      name: item.name,
      restaurantName: restaurant.name,
      count: (prev?.count ?? 0) + item.quantity,
    });
  }

  const cuisineMap = new Map(current.preferredCuisines.map((c) => [c.cuisine, c.count]));
  const primaryCuisine = restaurant.cuisine.split(",")[0]?.trim() || "Indian";
  cuisineMap.set(primaryCuisine, (cuisineMap.get(primaryCuisine) ?? 0) + 1);

  const favRests = [...restMap.values()].sort((a, b) => b.orderCount - a.orderCount).slice(0, 8);
  const favDishes = [...dishMap.values()].sort((a, b) => b.count - a.count).slice(0, 12);
  const favCuisines = [...cuisineMap.entries()]
    .map(([cuisine, count]) => ({ cuisine, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const preferredSpice = items[0]?.spiceLevel ?? current.preferredSpiceLevel;

  await db.query(
    `INSERT INTO user_preferences (user_id, favorite_restaurants_json, favorite_dishes_json, preferred_cuisines_json, preferred_spice_level, total_orders, updated_at)
     VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       favorite_restaurants_json = EXCLUDED.favorite_restaurants_json,
       favorite_dishes_json = EXCLUDED.favorite_dishes_json,
       preferred_cuisines_json = EXCLUDED.preferred_cuisines_json,
       preferred_spice_level = EXCLUDED.preferred_spice_level,
       total_orders = EXCLUDED.total_orders,
       updated_at = NOW()`,
    [
      userId,
      JSON.stringify(favRests),
      JSON.stringify(favDishes),
      JSON.stringify(favCuisines),
      preferredSpice,
      current.totalOrders + 1,
    ],
  );
}

export async function clearUserPreferences(db: DbExecutor, userId: string): Promise<void> {
  await db.query("DELETE FROM user_preferences WHERE user_id = $1", [userId]);
}
