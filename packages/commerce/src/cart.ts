import crypto from "node:crypto";
import type { DbExecutor, TwiggyDatabase } from "@twiggy/db";
import {
  calculatePriceBreakdown,
  paiseToInr,
  TwiggyError,
  type CartItemView,
  type CartView,
  type PublicUser,
} from "@twiggy/shared";
import { generateId } from "./auth.ts";
import { rowToGuardrailDish, rowToGuardrailRestaurant, userToGuardrailUser, type DishRow, type RestaurantRow } from "./catalog.ts";
import { calculateDeliveryEta } from "./eta.ts";
import {
  assertDishAllowedForUser,
  checkDishCompatibility,
  validateBudget,
  validateRestaurantAvailability,
} from "./guardrails.ts";

interface CartRow {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  status: string;
  version: number;
  updated_at: Date | string;
}

export async function getOrCreateCart(db: DbExecutor, userId: string): Promise<CartRow> {
  const existing = await db.query<CartRow>("SELECT * FROM carts WHERE user_id = $1", [userId]);
  if (existing.rows[0]) return existing.rows[0];

  const id = generateId("cart");
  const inserted = await db.query<CartRow>(
    `INSERT INTO carts (id, user_id, restaurant_id, status, version)
     VALUES ($1, $2, NULL, 'active', 1)
     ON CONFLICT (user_id) DO UPDATE SET updated_at = carts.updated_at
     RETURNING *`,
    [id, userId],
  );
  return inserted.rows[0]!;
}

export async function invalidateUserConfirmations(db: DbExecutor, userId: string): Promise<void> {
  await db.query(
    `UPDATE order_confirmations
     SET invalidated_at = NOW()
     WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
    [userId],
  );
}

export function computeCartSnapshotHash(input: {
  user: PublicUser;
  restaurantId: string | null;
  restaurantIsOpen: boolean | null;
  items: CartItemView[];
  totalPaise: number;
}): string {
  const canonical = {
    userId: input.user.id,
    diet: input.user.diet,
    allergens: [...input.user.allergens].sort(),
    address: input.user.address,
    city: input.user.city,
    restaurantId: input.restaurantId,
    restaurantIsOpen: input.restaurantIsOpen,
    totalPaise: input.totalPaise,
    items: [...input.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export async function buildCartView(db: DbExecutor, user: PublicUser): Promise<{ view: CartView; version: number; snapshotHash: string }> {
  const cart = await getOrCreateCart(db, user.id);
  const itemsRes = await db.query<
    DishRow & {
      cart_quantity: number;
      snapshot_unit_price_paise: number;
    }
  >(
    `SELECT d.*, ci.quantity AS cart_quantity, ci.unit_price_paise AS snapshot_unit_price_paise
     FROM cart_items ci
     INNER JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.cart_id = $1
     ORDER BY ci.created_at ASC`,
    [cart.id],
  );

  let restaurant: RestaurantRow | null = null;
  if (cart.restaurant_id) {
    const rRes = await db.query<RestaurantRow>("SELECT * FROM restaurants WHERE id = $1", [cart.restaurant_id]);
    restaurant = rRes.rows[0] ?? null;
  }

  const warnings: string[] = [];
  const guardrailUser = userToGuardrailUser(user);
  let subtotalPaise = 0;
  let maxPrep = 0;
  let itemCount = 0;

  const items: CartItemView[] = itemsRes.rows.map((row) => {
    const unitPricePaise = row.price_paise;
    if (row.snapshot_unit_price_paise !== row.price_paise) {
      warnings.push(`Price of "${row.name}" updated from ₹${paiseToInr(row.snapshot_unit_price_paise)} to ₹${paiseToInr(row.price_paise)}.`);
    }
    const lineTotalPaise = unitPricePaise * row.cart_quantity;
    subtotalPaise += lineTotalPaise;
    itemCount += row.cart_quantity;
    maxPrep = Math.max(maxPrep, row.prep_minutes);

    const compat = checkDishCompatibility(guardrailUser, rowToGuardrailDish(row));
    if (!compat.allowed) {
      warnings.push(...compat.reasons);
    }

    const allergens = Array.isArray(row.allergens_json)
      ? row.allergens_json
      : typeof row.allergens_json === "string"
        ? (JSON.parse(row.allergens_json) as string[])
        : [];

    return {
      dishId: row.id,
      name: row.name,
      quantity: row.cart_quantity,
      unitPricePaise,
      unitPriceInr: paiseToInr(unitPricePaise),
      lineTotalPaise,
      lineTotalInr: paiseToInr(lineTotalPaise),
      dietType: row.diet_type,
      isJainFriendly: row.is_jain_friendly && row.jain_verified,
      spiceLevel: row.spice_level,
      allergens,
      allergensKnown: row.allergens_known,
      prepMinutes: row.prep_minutes,
      isAvailable: row.is_available,
    };
  });

  if (restaurant && !restaurant.is_open) {
    warnings.push(`"${restaurant.name}" is currently closed and cannot accept orders.`);
  }

  const pricing = calculatePriceBreakdown(subtotalPaise);
  if (items.length > 0) {
    const budgetCheck = validateBudget(pricing.totalPaise, guardrailUser.defaultBudgetPaise);
    if (!budgetCheck.ok) {
      warnings.push(budgetCheck.message);
    }
  }

  const eta = restaurant && items.length > 0
    ? calculateDeliveryEta(maxPrep, user.lat, user.lng, restaurant.lat, restaurant.lng)
    : null;

  const snapshotHash = computeCartSnapshotHash({
    user,
    restaurantId: restaurant?.id ?? null,
    restaurantIsOpen: restaurant?.is_open ?? null,
    items,
    totalPaise: pricing.totalPaise,
  });

  return {
    view: {
      cartId: cart.id,
      restaurantId: restaurant?.id ?? null,
      restaurantName: restaurant?.name ?? null,
      restaurantIsOpen: restaurant?.is_open ?? null,
      items,
      pricing,
      eta,
      itemCount,
      warnings,
      updatedAt: new Date(cart.updated_at).toISOString(),
    },
    version: cart.version,
    snapshotHash,
  };
}

export async function viewCart(db: TwiggyDatabase, user: PublicUser): Promise<CartView> {
  const { view } = await buildCartView(db, user);
  return view;
}

export async function addToCart(
  db: TwiggyDatabase,
  user: PublicUser,
  input: { dish_id: string; quantity?: number; replace_cart?: boolean },
): Promise<CartView> {
  const qty = Math.floor(input.quantity ?? 1);
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new TwiggyError("VALIDATION_ERROR", "Quantity must be an integer between 1 and 50.", 400);
  }

  await db.transaction(async (tx) => {
    const dishRes = await tx.query<DishRow>("SELECT * FROM dishes WHERE id = $1", [input.dish_id]);
    const dish = dishRes.rows[0];
    if (!dish) {
      throw new TwiggyError("NOT_FOUND", `Dish "${input.dish_id}" not found.`, 404);
    }

    const restRes = await tx.query<RestaurantRow>("SELECT * FROM restaurants WHERE id = $1", [dish.restaurant_id]);
    const restaurant = restRes.rows[0];
    if (!restaurant) {
      throw new TwiggyError("NOT_FOUND", "Restaurant for this dish was not found.", 404);
    }

    // Hard backend guardrails BEFORE modifying cart!
    validateRestaurantAvailability(rowToGuardrailRestaurant(restaurant));
    assertDishAllowedForUser(userToGuardrailUser(user), rowToGuardrailDish(dish));

    const cart = await getOrCreateCart(tx, user.id);

    if (cart.restaurant_id && cart.restaurant_id !== restaurant.id) {
      if (input.replace_cart) {
        await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);
      } else {
        throw new TwiggyError(
          "MIXED_RESTAURANT_CART",
          "Your cart already contains items from another restaurant. Clear your cart or pass replace_cart=true to switch restaurants.",
          409,
          { currentRestaurantId: cart.restaurant_id, requestedRestaurantId: restaurant.id },
        );
      }
    }

    const existingItem = await tx.query<{ quantity: number }>(
      "SELECT quantity FROM cart_items WHERE cart_id = $1 AND dish_id = $2",
      [cart.id, dish.id],
    );

    if (existingItem.rows[0]) {
      const newQty = existingItem.rows[0].quantity + qty;
      if (newQty > 50) {
        throw new TwiggyError("VALIDATION_ERROR", "Maximum quantity per dish is 50.", 400);
      }
      await tx.query(
        `UPDATE cart_items
         SET quantity = $1, unit_price_paise = $2, updated_at = NOW()
         WHERE cart_id = $3 AND dish_id = $4`,
        [newQty, dish.price_paise, cart.id, dish.id],
      );
    } else {
      await tx.query(
        `INSERT INTO cart_items (id, cart_id, dish_id, quantity, unit_price_paise)
         VALUES ($1, $2, $3, $4, $5)`,
        [generateId("ci"), cart.id, dish.id, qty, dish.price_paise],
      );
    }

    await tx.query(
      `UPDATE carts SET restaurant_id = $1, version = version + 1, updated_at = NOW() WHERE id = $2`,
      [restaurant.id, cart.id],
    );

    // Every cart mutation invalidates existing preview confirmations!
    await invalidateUserConfirmations(tx, user.id);
  });

  return viewCart(db, user);
}

export async function updateCartItem(
  db: TwiggyDatabase,
  user: PublicUser,
  input: { dish_id: string; quantity: number },
): Promise<CartView> {
  const qty = Math.floor(input.quantity);
  if (!Number.isFinite(qty) || qty < 0 || qty > 50) {
    throw new TwiggyError("VALIDATION_ERROR", "Quantity must be an integer between 0 and 50.", 400);
  }

  await db.transaction(async (tx) => {
    const cart = await getOrCreateCart(tx, user.id);
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM cart_items WHERE cart_id = $1 AND dish_id = $2",
      [cart.id, input.dish_id],
    );
    if (!existing.rows[0]) {
      throw new TwiggyError("NOT_FOUND", `Dish "${input.dish_id}" is not in your cart.`, 404);
    }

    if (qty === 0) {
      await tx.query("DELETE FROM cart_items WHERE cart_id = $1 AND dish_id = $2", [cart.id, input.dish_id]);
      const rem = await tx.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM cart_items WHERE cart_id = $1", [cart.id]);
      const nextRestId = Number(rem.rows[0]?.cnt ?? 0) === 0 ? null : cart.restaurant_id;
      await tx.query(
        "UPDATE carts SET restaurant_id = $1, version = version + 1, updated_at = NOW() WHERE id = $2",
        [nextRestId, cart.id],
      );
    } else {
      const dishRes = await tx.query<DishRow>("SELECT * FROM dishes WHERE id = $1", [input.dish_id]);
      const dish = dishRes.rows[0];
      if (!dish) throw new TwiggyError("NOT_FOUND", "Dish no longer exists.", 404);
      assertDishAllowedForUser(userToGuardrailUser(user), rowToGuardrailDish(dish));

      await tx.query(
        `UPDATE cart_items SET quantity = $1, unit_price_paise = $2, updated_at = NOW()
         WHERE cart_id = $3 AND dish_id = $4`,
        [qty, dish.price_paise, cart.id, input.dish_id],
      );
      await tx.query("UPDATE carts SET version = version + 1, updated_at = NOW() WHERE id = $1", [cart.id]);
    }

    await invalidateUserConfirmations(tx, user.id);
  });

  return viewCart(db, user);
}

export async function removeFromCart(
  db: TwiggyDatabase,
  user: PublicUser,
  dishId: string,
): Promise<CartView> {
  return updateCartItem(db, user, { dish_id: dishId, quantity: 0 });
}

export async function clearCart(db: TwiggyDatabase, user: PublicUser): Promise<CartView> {
  await db.transaction(async (tx) => {
    const cart = await getOrCreateCart(tx, user.id);
    await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);
    await tx.query(
      "UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = NOW() WHERE id = $1",
      [cart.id],
    );
    await invalidateUserConfirmations(tx, user.id);
  });
  return viewCart(db, user);
}
