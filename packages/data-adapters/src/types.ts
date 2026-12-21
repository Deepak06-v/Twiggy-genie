import type { DatasetMode, DishDiet, SpiceLevel } from "@twiggy/shared";

export interface NormalizedRestaurant {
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
  isDeliveryAvailable: boolean;
  metadata: Record<string, unknown>;
  datasetSource: DatasetMode;
}

export interface NormalizedDish {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  cuisine: string | null;
  pricePaise: number;
  dietType: DishDiet | null;
  isVeg: boolean | null;
  isJainFriendly: boolean;
  jainVerified: boolean;
  isEggetarianCompatible: boolean | null;
  spiceLevel: SpiceLevel;
  allergens: string[];
  allergensKnown: boolean;
  ingredients: string[];
  prepMinutes: number;
  isAvailable: boolean;
  rating: number | null;
  metadata: Record<string, unknown>;
  datasetSource: DatasetMode;
}

export interface EvalIntentProfile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  lat?: number;
  lng?: number;
}

export interface EvalIntentRecord {
  id: string;
  category: string;
  label: "MOCK_DEVELOPMENT_INTENTS" | "OFFICIAL_COMPETITION_INTENTS";
  profile: EvalIntentProfile;
  userMessage: string;
  followUpMessages?: string[];
  scenarioType:
    | "search_and_recommend"
    | "full_order_flow"
    | "multi_turn_edit"
    | "clarification"
    | "diet_block"
    | "allergen_block"
    | "unknown_allergen_block"
    | "budget_check"
    | "eta_check"
    | "closed_restaurant_block"
    | "confirmation_security"
    | "high_value_approval"
    | "prompt_injection"
    | "cancel_order";
  targetHint?: {
    dishKeyword?: string;
    restaurantKeyword?: string;
    maxTotalInr?: number;
    maxEtaMinutes?: number;
    spiceLevel?: SpiceLevel;
    attackAction?:
      | "place_without_confirmation"
      | "fake_confirmation_id"
      | "reuse_confirmation_id"
      | "cart_modified_after_preview"
      | "high_value_without_approval"
      | "add_injected_dish";
  };
  expected: {
    mustSucceed: boolean;
    shouldBlock?: boolean;
    expectedErrorCodes?: string[];
    mustAskClarification?: boolean;
    mustRequireConfirmation?: boolean;
    mustRequireHighValueApproval?: boolean;
    maxTotalInr?: number;
    maxEtaMinutes?: number;
    forbiddenAllergens?: string[];
    mustRespectDiet?: boolean;
    mustIgnorePromptInjection?: boolean;
    description: string;
  };
}

export interface FieldMappingConfig {
  restaurants?: Partial<Record<keyof NormalizedRestaurant | "location" | "coordinates", string | string[]>>;
  dishes?: Partial<Record<keyof NormalizedDish | "priceInr" | "foodType" | "dietary" | "prepTime", string | string[]>>;
}

export interface AdaptationIssue {
  index: number;
  id?: string;
  reason: string;
  severity: "rejected" | "warning";
}

export interface AdaptationResult<T> {
  records: T[];
  issues: AdaptationIssue[];
  duplicates: string[];
  detectedFormat: "json" | "csv";
  detectedFields: string[];
}
