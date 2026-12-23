import { formatInr, type CartView, type OrderPreviewResult, type OrderView } from "@twiggy/shared";

export interface McpParsedResponse {
  ok?: boolean;
  code?: string;
  message?: string;
  [key: string]: unknown;
}

const REDACTED_KEYS = new Set([
  "high_value_approval_token",
  "highValueApprovalToken",
  "token",
  "authorization",
  "password",
  "apiKey",
  "api_key",
]);

/**
 * Strips any sensitive fields before storing tool arguments in traces or UI events.
 */
export function redactTraceInput(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (REDACTED_KEYS.has(k)) {
      out[k] = "[REDACTED]";
    } else if (k === "confirmation_id" && typeof v === "string" && v.length > 14) {
      out[k] = `${v.slice(0, 12)}…`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function summarizeToolSuccess(tool: string, data: McpParsedResponse): string {
  if (tool === "search_restaurants") return `Found ${String(data.count ?? 0)} matching restaurants`;
  if (tool === "get_menu") return `Loaded menu (${String(data.safeDishesCount ?? 0)}/${String(data.totalDishes ?? 0)} safe dishes)`;
  if (tool === "add_to_cart" || tool === "update_cart_item" || tool === "remove_from_cart" || tool === "view_cart") {
    const cart = data.cart as CartView | undefined;
    return cart ? `${cart.itemCount} item(s) • Total ${formatInr(cart.pricing.totalPaise)}` : "Cart updated";
  }
  if (tool === "preview_order") {
    const p = data.preview as OrderPreviewResult | undefined;
    return p
      ? `Preview ready • Total ${formatInr(p.pricing.totalPaise)}${p.requiresHighValueApproval ? " (needs >₹2,000 approval)" : ""}`
      : "Preview generated";
  }
  if (tool === "approve_high_value_order") return "High-value approval recorded";
  if (tool === "place_order") {
    const o = data.order as OrderView | undefined;
    return o ? `Order ${o.id} placed (${o.status})` : "Order placed";
  }
  if (tool === "track_order") {
    const o = data.order as OrderView | undefined;
    return o ? `Status: ${o.status}` : "Order tracked";
  }
  if (tool === "cancel_order") return "Order cancelled";
  return "Completed";
}
