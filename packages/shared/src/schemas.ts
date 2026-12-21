import { z } from "zod";
import { DATASET_MODES, DIET_VALUES, ORDER_STATUSES, SPICE_LEVELS } from "./constants.ts";

export const DietSchema = z.enum(DIET_VALUES);
export const SpiceLevelSchema = z.enum(SPICE_LEVELS);
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export const DatasetModeSchema = z.enum(DATASET_MODES);

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().max(64)).max(30).default([]),
  city: z.string().min(1).max(80).default("Bengaluru"),
  budget: z.number().finite().positive().max(100000).default(500),
  name: z.string().min(1).max(120).optional(),
  address: z.string().min(1).max(300).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
});

export const SignupRequestSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  address: z.string().min(3).max(300).default("MG Road, Central"),
  city: z.string().min(2).max(80).default("Bengaluru"),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string().max(64)).max(30).default([]),
  defaultBudgetInr: z.number().finite().positive().max(100000).default(500),
});

export const LoginRequestSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(128),
});

export const UpdateProfileSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  address: z.string().min(3).max(300).optional(),
  city: z.string().min(2).max(80).optional(),
  lat: z.number().finite().min(-90).max(90).nullable().optional(),
  lng: z.number().finite().min(-180).max(180).nullable().optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().max(64)).max(30).optional(),
  defaultBudgetInr: z.number().finite().positive().max(100000).optional(),
});

export const SearchRestaurantsInputSchema = z.object({
  query: z.string().max(200).optional().describe("Keyword matching restaurant name, cuisine, or dish name"),
  city: z.string().max(80).optional().describe("City name (defaults to authenticated user's city)"),
  cuisine: z.string().max(80).optional().describe("Cuisine filter, e.g. South Indian, North Indian, Biryani, Chinese"),
  veg_only: z.boolean().optional().describe("Filter strictly vegetarian compatible options"),
  diet: DietSchema.optional().describe("Optional stricter dietary filter (cannot weaken user profile diet)"),
  min_rating: z.number().finite().min(0).max(5).optional().describe("Minimum restaurant rating"),
  max_price: z.number().finite().positive().max(100000).optional().describe("Maximum dish price / budget in INR"),
  min_price: z.number().finite().min(0).max(100000).optional().describe("Minimum dish price in INR"),
  max_eta_minutes: z.number().finite().positive().max(240).optional().describe("Maximum total delivery ETA in minutes"),
  spice_level: SpiceLevelSchema.optional().describe("Preferred spice level filter"),
  open_only: z.boolean().optional().describe("Only include currently open restaurants (defaults to true)"),
  limit: z.number().int().min(1).max(50).optional().describe("Maximum restaurants to return (default 15)"),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).max(120).describe("The unique restaurant ID"),
  safe_only: z.boolean().optional().describe("If true, hide dishes incompatible with the user's diet/allergens"),
  max_price: z.number().finite().positive().max(100000).optional().describe("Optional max dish price in INR"),
  spice_level: SpiceLevelSchema.optional().describe("Optional spice level filter"),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().min(1).max(120).describe("The unique dish ID to add"),
  quantity: z.number().int().min(1).max(50).default(1).describe("Quantity to add (1 to 50)"),
  replace_cart: z.boolean().optional().describe("If true, clears existing items from another restaurant before adding"),
});

export const UpdateCartItemInputSchema = z.object({
  dish_id: z.string().min(1).max(120).describe("The dish ID in the user's cart"),
  quantity: z.number().int().min(0).max(50).describe("New total quantity (0 removes the item)"),
});

export const RemoveFromCartInputSchema = z.object({
  dish_id: z.string().min(1).max(120).describe("The dish ID to remove from the user's cart"),
});

export const ViewCartInputSchema = z.object({});

export const PreviewOrderInputSchema = z.object({
  budget_limit_inr: z.number().finite().positive().max(100000).optional().describe("Optional explicit total-order budget limit in INR"),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().min(1).max(200).describe("Valid, unexpired confirmation_id returned by preview_order"),
  high_value_approval_token: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Mandatory secondary approval token when final total exceeds ₹2,000"),
});

export const ApproveHighValueOrderSchema = z.object({
  confirmation_id: z.string().min(1).max(200),
  approved_total_inr: z.number().finite().positive().max(1000000),
});

export const TrackOrderInputSchema = z.object({
  order_id: z.string().min(1).max(120).describe("The order ID to track"),
});

export const CancelOrderInputSchema = z.object({
  order_id: z.string().min(1).max(120).describe("The order ID to cancel"),
  reason: z.string().max(300).optional().describe("Optional cancellation reason"),
});

export const GenieChatRequestSchema = z.object({
  sessionId: z.string().max(120).optional(),
  message: z.string().min(1).max(2000),
});
