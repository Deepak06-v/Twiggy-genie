import type { DatasetMode, Diet, DishDiet, OrderStatus, SpiceLevel } from "./constants.ts";
import type { PriceBreakdown } from "./money.ts";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudgetInr: number;
  isEvalUser: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EtaEstimate {
  prepMinutes: number;
  travelMinutes: number;
  totalMinutes: number;
  distanceKm: number | null;
  roadDistanceKm: number | null;
  estimationMethod: "haversine_road_adjusted" | "city_level_fallback";
}

export interface RestaurantSummary {
  id: string;
  name: string;
  description: string;
  cuisine: string;
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
  rating: number;
  isOpen: boolean;
  openingHours: string | null;
  priceBand?: number | null;
  isDeliveryAvailable: boolean;
  minPriceInr: number | null;
  safeDishCount: number;
  matchingDishes: Array<{
    id: string;
    name: string;
    priceInr: number;
    spiceLevel: SpiceLevel;
    spiceRating?: number | null;
    dietType: DishDiet;
    isJainFriendly: boolean;
    prepMinutes: number;
  }>;
  eta: EtaEstimate;
  datasetSource: DatasetMode;
  untrustedTextNotice: string;
}

export interface DishView {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  cuisine: string | null;
  pricePaise: number;
  priceInr: number;
  dietType: DishDiet | null;
  isVeg: boolean | null;
  isJainFriendly: boolean;
  jainVerified: boolean;
  isEggetarianCompatible: boolean | null;
  spiceLevel: SpiceLevel;
  spiceRating?: number | null;
  allergens: string[];
  allergensKnown: boolean;
  ingredients: string[];
  prepMinutes: number;
  isAvailable: boolean;
  rating: number | null;
  compatibility: {
    allowedForUser: boolean;
    reasons: string[];
  };
  datasetSource: DatasetMode;
}

export interface CartItemView {
  dishId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  unitPriceInr: number;
  lineTotalPaise: number;
  lineTotalInr: number;
  dietType: DishDiet | null;
  isJainFriendly: boolean;
  spiceLevel: SpiceLevel;
  allergens: string[];
  allergensKnown: boolean;
  prepMinutes: number;
  isAvailable: boolean;
}

export interface CartView {
  cartId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpen: boolean | null;
  items: CartItemView[];
  pricing: PriceBreakdown;
  eta: EtaEstimate | null;
  itemCount: number;
  warnings: string[];
  updatedAt: string;
}

export interface OrderPreviewResult {
  confirmationId: string;
  expiresAt: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
  };
  items: CartItemView[];
  pricing: PriceBreakdown;
  eta: EtaEstimate;
  requiresHighValueApproval: boolean;
  highValueThresholdInr: number;
  approvalMessage: string | null;
  warnings: string[];
  deliveryAddress: string;
  nextStep: string;
}

export interface OrderStatusEvent {
  previousStatus: OrderStatus | null;
  newStatus: OrderStatus;
  source: string;
  note: string | null;
  createdAt: string;
}

export interface OrderView {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  deliveryAddress: string;
  city: string;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
    unitPriceInr: number;
    lineTotalPaise: number;
    lineTotalInr: number;
  }>;
  pricing: PriceBreakdown;
  estimatedEtaMinutes: number;
  highValueApproved: boolean;
  createdAt: string;
  updatedAt: string;
  cancelledReason: string | null;
  timeline: OrderStatusEvent[];
}

export interface ToolTraceItem {
  id: string;
  tool: string;
  label: string;
  status: "running" | "completed" | "failed";
  summary: string;
  durationMs?: number;
  inputPreview?: Record<string, unknown>;
  errorCode?: string;
}

export type GenieStreamEvent =
  | { type: "session"; sessionId: string; engine: "llm" | "deterministic-fallback"; model: string }
  | { type: "tool_start"; trace: ToolTraceItem }
  | { type: "tool_end"; trace: ToolTraceItem }
  | { type: "delta"; text: string }
  | { type: "cart_update"; cart: CartView }
  | { type: "preview"; preview: OrderPreviewResult }
  | { type: "order_placed"; order: OrderView }
  | { type: "done"; messageId: string }
  | { type: "error"; code: string; message: string };

export interface DatasetInfo {
  mode: DatasetMode;
  activeSource: DatasetMode;
  isOfficialDataLoaded: boolean;
  restaurantCount: number;
  dishCount: number;
  intentCount: number;
  lastImport: {
    source: string;
    importedAt: string;
    restaurantsInserted: number;
    dishesInserted: number;
    rejectedCount: number;
  } | null;
}

export interface UserPreferenceSummary {
  favoriteRestaurants: Array<{ restaurantId: string; name: string; orderCount: number }>;
  favoriteDishes: Array<{ dishId: string; name: string; restaurantName: string; count: number }>;
  preferredCuisines: Array<{ cuisine: string; count: number }>;
  preferredSpiceLevel: SpiceLevel | null;
  totalOrders: number;
}
