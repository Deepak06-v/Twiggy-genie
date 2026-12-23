import type { z } from "zod";
import {
  AddToCartInputSchema,
  ApproveHighValueOrderSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  RemoveFromCartInputSchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
  UpdateCartItemInputSchema,
  ViewCartInputSchema,
} from "@twiggy/shared";

/**
 * Explicit allowlist of MCP tools exposed to the Genie LLM's automatic tool-selection loop.
 *
 * CRITICAL SECURITY INVARIANT:
 * - `place_order`, `approve_high_value_order`, and `cancel_order` are NEVER exposed to the LLM.
 * - Those consequential actions remain publicly registered on `/mcp` for external MCP clients,
 *   while Genie invokes them ONLY from trusted application code after independent state verification.
 */
export const LLM_ALLOWED_TOOLS = new Set<string>([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "update_cart_item",
  "remove_from_cart",
  "preview_order",
  "track_order",
]);

export const APP_ONLY_TOOLS = new Set<string>([
  "place_order",
  "approve_high_value_order",
  "cancel_order",
]);

export const TOOL_SCHEMAS: Record<string, z.ZodTypeAny> = {
  search_restaurants: SearchRestaurantsInputSchema,
  get_menu: GetMenuInputSchema,
  add_to_cart: AddToCartInputSchema,
  view_cart: ViewCartInputSchema,
  update_cart_item: UpdateCartItemInputSchema,
  remove_from_cart: RemoveFromCartInputSchema,
  preview_order: PreviewOrderInputSchema,
  place_order: PlaceOrderInputSchema,
  track_order: TrackOrderInputSchema,
  cancel_order: CancelOrderInputSchema,
  approve_high_value_order: ApproveHighValueOrderSchema,
};

export function isToolAllowedForLlm(toolName: string): boolean {
  return LLM_ALLOWED_TOOLS.has(toolName);
}
