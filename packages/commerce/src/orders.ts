import type { DbExecutor, TwiggyDatabase } from "@twiggy/db";
import {
  ACTIVE_ORDER_FLOW,
  calculatePriceBreakdown,
  DEFAULT_CONFIRMATION_TTL_MINUTES,
  formatInr,
  inrToPaise,
  paiseToInr,
  TwiggyError,
  type OrderPreviewResult,
  type OrderStatus,
  type OrderStatusEvent,
  type OrderView,
  type PublicUser,
  type SpiceLevel,
} from "@twiggy/shared";
import { generateId, generateSecureToken, hashToken } from "./auth.ts";
import { buildCartView, getOrCreateCart } from "./cart.ts";
import { rowToGuardrailDish, rowToGuardrailRestaurant, userToGuardrailUser, type DishRow, type RestaurantRow } from "./catalog.ts";
import {
  assertDishAllowedForUser,
  assertOrderCancellable,
  assertValidStatusTransition,
  getHighValueThresholdPaise,
  validateBudget,
  validateHighValueApproval,
  validateOrderConfirmation,
  validateRestaurantAvailability,
} from "./guardrails.ts";
import { recordOrderPreferences } from "./preferences.ts";

interface ConfirmationRow {
  id: string;
  confirmation_hash: string;
  user_id: string;
  cart_id: string;
  restaurant_id: string;
  cart_version: number;
  snapshot_hash: string;
  snapshot_json: Record<string, unknown> | string;
  subtotal_paise: number;
  tax_paise: number;
  delivery_fee_paise: number;
  total_paise: number;
  budget_limit_paise: number | null;
  requires_high_value_approval: boolean;
  high_value_approval_hash: string | null;
  high_value_approved_at: Date | string | null;
  expires_at: Date | string;
  used_at: Date | string | null;
  invalidated_at: Date | string | null;
}

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string | null;
  status: OrderStatus;
  delivery_address: string;
  city: string;
  items_json: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
    unitPriceInr: number;
    lineTotalPaise: number;
    lineTotalInr: number;
  }> | string;
  subtotal_paise: number;
  tax_paise: number;
  delivery_fee_paise: number;
  total_paise: number;
  estimated_eta_minutes: number;
  high_value_approved: boolean;
  cancelled_reason: string | null;
  next_transition_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface StatusHistoryRow {
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  source: string;
  note: string | null;
  created_at: Date | string;
}

function getConfirmationTtlMinutes(): number {
  const n = Number(process.env.CONFIRMATION_TTL_MINUTES);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CONFIRMATION_TTL_MINUTES;
}

function getOrderTransitionSeconds(): number {
  const n = Number(process.env.ORDER_TRANSITION_SECONDS);
  return Number.isFinite(n) && n > 0 ? n : 20;
}

function toOrderView(row: OrderRow, historyRows: StatusHistoryRow[]): OrderView {
  const items = typeof row.items_json === "string"
    ? (JSON.parse(row.items_json) as OrderView["items"])
    : row.items_json;
  const pricing = calculatePriceBreakdown(row.subtotal_paise);
  // Use persisted authoritative money values
  pricing.taxPaise = row.tax_paise;
  pricing.deliveryFeePaise = row.delivery_fee_paise;
  pricing.totalPaise = row.total_paise;
  pricing.taxInr = paiseToInr(row.tax_paise);
  pricing.deliveryFeeInr = paiseToInr(row.delivery_fee_paise);
  pricing.totalInr = paiseToInr(row.total_paise);
  pricing.freeDeliveryApplied = row.delivery_fee_paise === 0;

  return {
    id: row.id,
    userId: row.user_id,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name,
    status: row.status,
    deliveryAddress: row.delivery_address,
    city: row.city,
    items,
    pricing,
    estimatedEtaMinutes: row.estimated_eta_minutes,
    highValueApproved: Boolean(row.high_value_approved),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    cancelledReason: row.cancelled_reason,
    timeline: historyRows.map((h) => ({
      previousStatus: h.previous_status,
      newStatus: h.new_status,
      source: h.source,
      note: h.note,
      createdAt: new Date(h.created_at).toISOString(),
    })),
  };
}

async function revalidateCartItemsInTx(tx: DbExecutor, user: PublicUser, cartId: string, restaurantId: string): Promise<{
  restaurant: RestaurantRow;
  dishes: Array<DishRow & { quantity: number }>;
}> {
  const restRes = await tx.query<RestaurantRow>("SELECT * FROM restaurants WHERE id = $1", [restaurantId]);
  const restaurant = restRes.rows[0];
  if (!restaurant) {
    throw new TwiggyError("NOT_FOUND", "Restaurant no longer exists.", 404);
  }
  validateRestaurantAvailability(rowToGuardrailRestaurant(restaurant));

  const itemsRes = await tx.query<DishRow & { quantity: number }>(
    `SELECT d.*, ci.quantity FROM cart_items ci
     INNER JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.cart_id = $1`,
    [cartId],
  );
  if (itemsRes.rows.length === 0) {
    throw new TwiggyError("EMPTY_CART", "Your cart is empty.", 400);
  }

  const gUser = userToGuardrailUser(user);
  for (const row of itemsRes.rows) {
    assertDishAllowedForUser(gUser, rowToGuardrailDish(row));
  }

  return { restaurant, dishes: itemsRes.rows };
}

export async function previewOrder(
  db: TwiggyDatabase,
  user: PublicUser,
  options?: { budget_limit_inr?: number },
): Promise<OrderPreviewResult> {
  return db.transaction(async (tx) => {
    const cart = await getOrCreateCart(tx, user.id);
    if (!cart.restaurant_id) {
      throw new TwiggyError("EMPTY_CART", "Your cart is empty. Add items before previewing an order.", 400);
    }

    // Revalidate restaurant open status, dish availability, diet, and allergens from live DB rows
    const { restaurant } = await revalidateCartItemsInTx(tx, user, cart.id, cart.restaurant_id);
    const { view, version, snapshotHash } = await buildCartView(tx, user);

    if (view.items.length === 0) {
      throw new TwiggyError("EMPTY_CART", "Your cart is empty. Add items before previewing an order.", 400);
    }

    const budgetLimitPaise = options?.budget_limit_inr !== undefined
      ? inrToPaise(options.budget_limit_inr)
      : null;

    if (budgetLimitPaise !== null) {
      validateBudget(view.pricing.totalPaise, budgetLimitPaise, { strict: true });
    }

    const thresholdPaise = getHighValueThresholdPaise();
    const requiresHighValueApproval = view.pricing.totalPaise > thresholdPaise;

    // Invalidate any prior unused confirmations for this user so only the latest preview is valid
    await tx.query(
      `UPDATE order_confirmations
       SET invalidated_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
      [user.id],
    );

    const confirmationId = generateSecureToken("twg_conf");
    const confirmationHash = hashToken(confirmationId);
    const expiresAt = new Date(Date.now() + getConfirmationTtlMinutes() * 60 * 1000);

    await tx.query(
      `INSERT INTO order_confirmations (
         id, confirmation_hash, user_id, cart_id, restaurant_id, cart_version,
         snapshot_hash, snapshot_json, subtotal_paise, tax_paise, delivery_fee_paise,
         total_paise, budget_limit_paise, requires_high_value_approval, expires_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8::jsonb, $9, $10, $11,
         $12, $13, $14, $15
       )`,
      [
        generateId("cfdb"),
        confirmationHash,
        user.id,
        cart.id,
        restaurant.id,
        version,
        snapshotHash,
        JSON.stringify({ items: view.items, pricing: view.pricing }),
        view.pricing.subtotalPaise,
        view.pricing.taxPaise,
        view.pricing.deliveryFeePaise,
        view.pricing.totalPaise,
        budgetLimitPaise,
        requiresHighValueApproval,
        expiresAt.toISOString(),
      ],
    );

    const warnings = [...view.warnings];
    const approvalMessage = requiresHighValueApproval
      ? `HIGH-VALUE ORDER SAFEGUARD: Total ${formatInr(view.pricing.totalPaise)} exceeds ${formatInr(thresholdPaise)}. Explicit secondary approval is required before calling place_order.`
      : null;
    if (approvalMessage) warnings.push(approvalMessage);

    return {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        isOpen: restaurant.is_open,
      },
      items: view.items,
      pricing: view.pricing,
      eta: view.eta!,
      requiresHighValueApproval,
      highValueThresholdInr: paiseToInr(thresholdPaise),
      approvalMessage,
      warnings,
      deliveryAddress: `${user.address}, ${user.city}`,
      nextStep: requiresHighValueApproval
        ? "Ask the user to explicitly approve the total above ₹2,000, call approve_high_value_order with exact approved_total_inr, then call place_order with confirmation_id and high_value_approval_token."
        : "Show this preview to the user and wait for explicit confirmation before calling place_order with confirmation_id.",
    };
  });
}

export async function approveHighValueOrder(
  db: TwiggyDatabase,
  user: PublicUser,
  input: { confirmation_id: string; approved_total_inr: number },
): Promise<{
  confirmationId: string;
  approvedTotalInr: number;
  highValueApprovalToken: string;
  approvedAt: string;
}> {
  return db.transaction(async (tx) => {
    const confHash = hashToken(input.confirmation_id.trim());
    const confRes = await tx.query<ConfirmationRow>(
      "SELECT * FROM order_confirmations WHERE confirmation_hash = $1 FOR UPDATE",
      [confHash],
    );
    const conf = confRes.rows[0];
    if (!conf) {
      throw new TwiggyError("CONFIRMATION_INVALID", "Invalid confirmation_id.", 400);
    }

    const { version, snapshotHash, view } = await buildCartView(tx, user);
    validateOrderConfirmation(
      {
        id: conf.id,
        userId: conf.user_id,
        restaurantId: conf.restaurant_id,
        snapshotHash: conf.snapshot_hash,
        cartVersion: conf.cart_version,
        totalPaise: conf.total_paise,
        requiresHighValueApproval: conf.requires_high_value_approval,
        highValueApprovalHash: conf.high_value_approval_hash,
        highValueApprovedAt: conf.high_value_approved_at ? new Date(conf.high_value_approved_at) : null,
        expiresAt: new Date(conf.expires_at),
        usedAt: conf.used_at ? new Date(conf.used_at) : null,
        invalidatedAt: conf.invalidated_at ? new Date(conf.invalidated_at) : null,
      },
      user.id,
      snapshotHash,
      version,
    );

    const approvedPaise = inrToPaise(input.approved_total_inr);
    if (approvedPaise !== view.pricing.totalPaise) {
      throw new TwiggyError(
        "VALIDATION_ERROR",
        `Approved amount ${formatInr(approvedPaise)} does not match the exact preview total ${formatInr(view.pricing.totalPaise)}.`,
        422,
        { expectedTotalPaise: view.pricing.totalPaise, providedTotalPaise: approvedPaise },
      );
    }

    const approvalToken = generateSecureToken("twg_hvap");
    const approvalHash = hashToken(approvalToken);
    const approvedAt = new Date();

    await tx.query(
      `UPDATE order_confirmations
       SET high_value_approval_hash = $1, high_value_approved_at = $2
       WHERE id = $3`,
      [approvalHash, approvedAt.toISOString(), conf.id],
    );

    return {
      confirmationId: input.confirmation_id,
      approvedTotalInr: paiseToInr(view.pricing.totalPaise),
      highValueApprovalToken: approvalToken,
      approvedAt: approvedAt.toISOString(),
    };
  });
}

export async function placeOrder(
  db: TwiggyDatabase,
  user: PublicUser,
  input: { confirmation_id: string; high_value_approval_token?: string },
): Promise<OrderView> {
  if (!input.confirmation_id || !input.confirmation_id.trim()) {
    throw new TwiggyError(
      "CONFIRMATION_REQUIRED",
      "confirmation_id is required. Call preview_order first.",
      400,
    );
  }

  return db.transaction(async (tx) => {
    const confHash = hashToken(input.confirmation_id.trim());
    // Lock confirmation row with FOR UPDATE to prevent concurrent duplicate placement / replay
    const confRes = await tx.query<ConfirmationRow>(
      "SELECT * FROM order_confirmations WHERE confirmation_hash = $1 FOR UPDATE",
      [confHash],
    );
    const conf = confRes.rows[0] ?? null;

    if (!conf) {
      throw new TwiggyError(
        "CONFIRMATION_INVALID",
        "Invalid confirmation_id. Call preview_order to obtain a valid confirmation ID.",
        400,
      );
    }

    // Security check order: ownership -> replay (used) -> invalidated -> expiry -> live cart snapshot!
    if (conf.user_id !== user.id) {
      throw new TwiggyError("FORBIDDEN", "This confirmation_id does not belong to the authenticated user.", 403);
    }
    if (conf.used_at) {
      throw new TwiggyError("CONFIRMATION_USED", "This confirmation_id has already been used to place an order.", 409);
    }
    if (conf.invalidated_at) {
      throw new TwiggyError("CONFIRMATION_STALE", "This confirmation_id was invalidated because the cart or profile changed. Please call preview_order again.", 409);
    }
    if (new Date(conf.expires_at).getTime() <= Date.now()) {
      throw new TwiggyError("CONFIRMATION_EXPIRED", "This confirmation_id has expired. Please call preview_order again.", 409);
    }

    // Recheck ownership, expiry, unused, invalidated, cart snapshot
    const cart = await getOrCreateCart(tx, user.id);
    if (!cart.restaurant_id) {
      throw new TwiggyError("CONFIRMATION_STALE", "Cart is now empty. Please add items and call preview_order again.", 409);
    }

    // Recheck restaurant status, dish availability, dietary compatibility, and allergens atomically!
    const { restaurant, dishes } = await revalidateCartItemsInTx(tx, user, cart.id, cart.restaurant_id);
    const { view, version, snapshotHash } = await buildCartView(tx, user);

    validateOrderConfirmation(
      {
        id: conf.id,
        userId: conf.user_id,
        restaurantId: conf.restaurant_id,
        snapshotHash: conf.snapshot_hash,
        cartVersion: conf.cart_version,
        totalPaise: conf.total_paise,
        requiresHighValueApproval: conf.requires_high_value_approval,
        highValueApprovalHash: conf.high_value_approval_hash,
        highValueApprovedAt: conf.high_value_approved_at ? new Date(conf.high_value_approved_at) : null,
        expiresAt: new Date(conf.expires_at),
        usedAt: conf.used_at ? new Date(conf.used_at) : null,
        invalidatedAt: conf.invalidated_at ? new Date(conf.invalidated_at) : null,
      },
      user.id,
      snapshotHash,
      version,
    );

    if (conf.budget_limit_paise !== null) {
      validateBudget(view.pricing.totalPaise, conf.budget_limit_paise, { strict: true });
    }

    const providedApprovalHash = input.high_value_approval_token
      ? hashToken(input.high_value_approval_token.trim())
      : null;

    validateHighValueApproval(
      view.pricing.totalPaise,
      {
        id: conf.id,
        requiresHighValueApproval: conf.requires_high_value_approval,
        highValueApprovalHash: conf.high_value_approval_hash,
        highValueApprovedAt: conf.high_value_approved_at ? new Date(conf.high_value_approved_at) : null,
      },
      providedApprovalHash,
    );

    // Mark confirmation as used INSIDE the same transaction
    const usedUpdate = await tx.query<{ id: string }>(
      `UPDATE order_confirmations
       SET used_at = NOW()
       WHERE id = $1 AND used_at IS NULL
       RETURNING id`,
      [conf.id],
    );
    if (usedUpdate.rows.length === 0) {
      throw new TwiggyError("CONFIRMATION_USED", "This confirmation_id has already been used.", 409);
    }

    const orderId = generateId("ord");
    const transitionSec = getOrderTransitionSeconds();
    const nextTransitionAt = new Date(Date.now() + transitionSec * 1000);
    const itemsSnapshot = view.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      unitPriceInr: item.unitPriceInr,
      lineTotalPaise: item.lineTotalPaise,
      lineTotalInr: item.lineTotalInr,
    }));

    const orderInsert = await tx.query<OrderRow>(
      `INSERT INTO orders (
         id, user_id, restaurant_id, restaurant_name, confirmation_id, status,
         delivery_address, city, items_json, subtotal_paise, tax_paise,
         delivery_fee_paise, total_paise, estimated_eta_minutes,
         high_value_approved, next_transition_at
       ) VALUES (
         $1, $2, $3, $4, $5, 'PLACED',
         $6, $7, $8::jsonb, $9, $10,
         $11, $12, $13,
         $14, $15
       ) RETURNING *`,
      [
        orderId,
        user.id,
        restaurant.id,
        restaurant.name,
        conf.id,
        `${user.address}, ${user.city}`,
        user.city,
        JSON.stringify(itemsSnapshot),
        view.pricing.subtotalPaise,
        view.pricing.taxPaise,
        view.pricing.deliveryFeePaise,
        view.pricing.totalPaise,
        view.eta?.totalMinutes ?? 30,
        view.pricing.totalPaise > getHighValueThresholdPaise(),
        nextTransitionAt.toISOString(),
      ],
    );

    const historyInsert = await tx.query<StatusHistoryRow>(
      `INSERT INTO order_status_history (id, order_id, previous_status, new_status, source, note)
       VALUES ($1, $2, NULL, 'PLACED', 'commerce_api', 'Order placed with verified confirmation_id')
       RETURNING previous_status, new_status, source, note, created_at`,
      [generateId("osh"), orderId],
    );

    // Clear active cart after successful placement
    await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);
    await tx.query(
      "UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = NOW() WHERE id = $1",
      [cart.id],
    );

    // Update user preference memory (G2)
    await recordOrderPreferences(
      tx,
      user.id,
      { id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine },
      dishes.map((d) => ({
        dishId: d.id,
        name: d.name,
        quantity: d.quantity,
        spiceLevel: d.spice_level as SpiceLevel,
      })),
    );

    return toOrderView(orderInsert.rows[0]!, historyInsert.rows);
  });
}

export async function trackOrder(
  db: TwiggyDatabase,
  user: PublicUser,
  orderId: string,
): Promise<OrderView> {
  // Advance any due lifecycle transition on read so tracking always reflects live persisted state
  await advanceOrderIfDue(db, orderId);

  const res = await db.query<OrderRow>("SELECT * FROM orders WHERE id = $1", [orderId]);
  const order = res.rows[0];
  if (!order) {
    throw new TwiggyError("NOT_FOUND", `Order "${orderId}" not found.`, 404);
  }
  if (order.user_id !== user.id) {
    throw new TwiggyError("FORBIDDEN", "You do not have permission to view this order.", 403);
  }

  const historyRes = await db.query<StatusHistoryRow>(
    `SELECT previous_status, new_status, source, note, created_at
     FROM order_status_history
     WHERE order_id = $1
     ORDER BY created_at ASC`,
    [orderId],
  );
  return toOrderView(order, historyRes.rows);
}

export async function listUserOrders(db: TwiggyDatabase, user: PublicUser): Promise<OrderView[]> {
  await advanceEligibleOrders(db);
  const res = await db.query<OrderRow>(
    "SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50",
    [user.id],
  );
  if (res.rows.length === 0) return [];

  const orderIds = res.rows.map((o) => o.id);
  const histRes = await db.query<StatusHistoryRow & { order_id: string }>(
    `SELECT order_id, previous_status, new_status, source, note, created_at
     FROM order_status_history
     WHERE order_id = ANY($1::text[])
     ORDER BY created_at ASC`,
    [orderIds],
  );

  const histByOrder = new Map<string, StatusHistoryRow[]>();
  for (const h of histRes.rows) {
    const arr = histByOrder.get(h.order_id) ?? [];
    arr.push(h);
    histByOrder.set(h.order_id, arr);
  }

  return res.rows.map((o) => toOrderView(o, histByOrder.get(o.id) ?? []));
}

export async function cancelOrder(
  db: TwiggyDatabase,
  user: PublicUser,
  orderId: string,
  reason?: string,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const res = await tx.query<OrderRow>("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const order = res.rows[0];
    if (!order) {
      throw new TwiggyError("NOT_FOUND", `Order "${orderId}" not found.`, 404);
    }
    if (order.user_id !== user.id) {
      throw new TwiggyError("FORBIDDEN", "You do not have permission to cancel this order.", 403);
    }

    assertOrderCancellable(order.status);

    const updated = await tx.query<OrderRow>(
      `UPDATE orders
       SET status = 'CANCELLED', cancelled_reason = $1, next_transition_at = NULL, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [reason?.trim() || "Cancelled by user", orderId],
    );

    await tx.query(
      `INSERT INTO order_status_history (id, order_id, previous_status, new_status, source, note)
       VALUES ($1, $2, $3, 'CANCELLED', 'user_request', $4)`,
      [generateId("osh"), orderId, order.status, reason?.trim() || "Cancelled by user"],
    );

    const historyRes = await tx.query<StatusHistoryRow>(
      `SELECT previous_status, new_status, source, note, created_at
       FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderId],
    );
    return toOrderView(updated.rows[0]!, historyRes.rows);
  });
}

export async function transitionOrderStatus(
  db: TwiggyDatabase,
  orderId: string,
  nextStatus: OrderStatus,
  source = "simulator",
  note?: string,
): Promise<OrderStatusEvent> {
  return db.transaction(async (tx) => {
    const res = await tx.query<OrderRow>("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const order = res.rows[0];
    if (!order) {
      throw new TwiggyError("NOT_FOUND", `Order "${orderId}" not found.`, 404);
    }
    assertValidStatusTransition(order.status, nextStatus);

    const isTerminal = nextStatus === "DELIVERED" || nextStatus === "CANCELLED";
    const nextTransitionAt = isTerminal
      ? null
      : new Date(Date.now() + getOrderTransitionSeconds() * 1000).toISOString();

    await tx.query(
      `UPDATE orders SET status = $1, next_transition_at = $2, updated_at = NOW() WHERE id = $3`,
      [nextStatus, nextTransitionAt, orderId],
    );

    const hist = await tx.query<StatusHistoryRow>(
      `INSERT INTO order_status_history (id, order_id, previous_status, new_status, source, note)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING previous_status, new_status, source, note, created_at`,
      [generateId("osh"), orderId, order.status, nextStatus, source, note ?? `Advanced to ${nextStatus}`],
    );

    const row = hist.rows[0]!;
    return {
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      source: row.source,
      note: row.note,
      createdAt: new Date(row.created_at).toISOString(),
    };
  });
}

export async function advanceOrderIfDue(db: TwiggyDatabase, orderId: string): Promise<boolean> {
  const res = await db.query<{ id: string; status: OrderStatus; next_transition_at: Date | string | null }>(
    "SELECT id, status, next_transition_at FROM orders WHERE id = $1",
    [orderId],
  );
  const row = res.rows[0];
  if (!row || !row.next_transition_at) return false;
  if (new Date(row.next_transition_at).getTime() > Date.now()) return false;

  const idx = ACTIVE_ORDER_FLOW.indexOf(row.status);
  if (idx < 0 || idx >= ACTIVE_ORDER_FLOW.length - 1) return false;
  const nextStatus = ACTIVE_ORDER_FLOW[idx + 1]!;
  try {
    await transitionOrderStatus(db, row.id, nextStatus, "simulator", `Automatic simulator step: ${row.status} → ${nextStatus}`);
    return true;
  } catch {
    return false;
  }
}

export async function advanceEligibleOrders(db: TwiggyDatabase): Promise<number> {
  // Multi-instance safe: lock due orders inside a transaction using FOR UPDATE SKIP LOCKED
  // so concurrent backend instances never produce duplicate status transitions.
  return db.transaction(async (tx) => {
    const dueRes = await tx.query<{ id: string; status: OrderStatus }>(
      `SELECT id, status
       FROM orders
       WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
         AND next_transition_at IS NOT NULL
         AND next_transition_at <= NOW()
       ORDER BY next_transition_at ASC
       LIMIT 50
       FOR UPDATE SKIP LOCKED`,
    );
    let advanced = 0;
    const transitionSec = getOrderTransitionSeconds();
    for (const row of dueRes.rows) {
      const idx = ACTIVE_ORDER_FLOW.indexOf(row.status);
      if (idx < 0 || idx >= ACTIVE_ORDER_FLOW.length - 1) continue;
      const nextStatus = ACTIVE_ORDER_FLOW[idx + 1]!;
      const isTerminal = nextStatus === "DELIVERED";
      const nextTransitionAt = isTerminal
        ? null
        : new Date(Date.now() + transitionSec * 1000).toISOString();

      await tx.query(
        `UPDATE orders SET status = $1, next_transition_at = $2, updated_at = NOW() WHERE id = $3`,
        [nextStatus, nextTransitionAt, row.id],
      );
      await tx.query(
        `INSERT INTO order_status_history (id, order_id, previous_status, new_status, source, note)
         VALUES ($1, $2, $3, $4, 'simulator', $5)`,
        [generateId("osh"), row.id, row.status, nextStatus, `Automatic simulator step: ${row.status} → ${nextStatus}`],
      );
      advanced++;
    }
    return advanced;
  });
}
