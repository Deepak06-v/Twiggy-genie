import { describe, expect, it } from "vitest";
import {
  calculatePriceBreakdown,
  normalizeAllergenMetadata,
  normalizeDiet,
  normalizeUserAllergens,
} from "@twiggy/shared";
import {
  assertOrderCancellable,
  assertValidStatusTransition,
  calculateDeliveryEta,
  validateAllergens,
  validateBudget,
  validateDietaryCompatibility,
  validateHighValueApproval,
  validateRestaurantAvailability,
} from "@twiggy/commerce";
import { adaptDishes, adaptRestaurants } from "@twiggy/data-adapters";

describe("Normalization & Money Helpers", () => {
  it("normalizes dietary variants cleanly", () => {
    expect(normalizeDiet("vegetarian")).toBe("veg");
    expect(normalizeDiet("Jain-Friendly")).toBe("jain");
    expect(normalizeDiet("egg")).toBe("eggetarian");
    expect(normalizeDiet("Non-Veg")).toBe("nonveg");
  });

  it("normalizes allergen synonyms including groundnut/milk/wheat", () => {
    expect(normalizeUserAllergens(["peanut", "groundnuts", "milk", "wheat"])).toEqual([
      "dairy",
      "gluten",
      "peanuts",
    ]);
  });

  it("fails closed (known: false) when allergen metadata is missing or unknown", () => {
    expect(normalizeAllergenMetadata(null)).toEqual({ known: false, allergens: [] });
    expect(normalizeAllergenMetadata(undefined)).toEqual({ known: false, allergens: [] });
    expect(normalizeAllergenMetadata("")).toEqual({ known: false, allergens: [] });
    expect(normalizeAllergenMetadata("unknown")).toEqual({ known: false, allergens: [] });
    expect(normalizeAllergenMetadata([])).toEqual({ known: true, allergens: [] });
    expect(normalizeAllergenMetadata("none")).toEqual({ known: true, allergens: [] });
  });

  it("calculates server-side pricing in integer paise", () => {
    const p1 = calculatePriceBreakdown(20000); // ₹200
    expect(p1.taxPaise).toBe(1000); // 5% = ₹10
    expect(p1.deliveryFeePaise).toBe(3500); // ₹35
    expect(p1.totalPaise).toBe(24500); // ₹245

    const p2 = calculatePriceBreakdown(50000); // ₹500 -> free delivery
    expect(p2.freeDeliveryApplied).toBe(true);
    expect(p2.deliveryFeePaise).toBe(0);
    expect(p2.totalPaise).toBe(52500);
  });
});

describe("Guardrails (Diet, Allergen, Budget, High-Value, Lifecycle)", () => {
  it("enforces veg / jain / eggetarian / nonveg strictly", () => {
    expect(
      validateDietaryCompatibility(
        { diet: "veg" },
        { id: "d1", name: "Veg-named Chicken", dietType: "nonveg", isVeg: false, isJainFriendly: false, jainVerified: false, isEggetarianCompatible: false, ingredients: [], allergens: [] },
      ).ok,
    ).toBe(false);

    expect(
      validateDietaryCompatibility(
        { diet: "veg" },
        { id: "d2", name: "Mystery Dish", dietType: null, isVeg: null, isJainFriendly: false, jainVerified: false, isEggetarianCompatible: null, ingredients: [], allergens: [] },
      ).ok,
    ).toBe(false);

    expect(
      validateDietaryCompatibility(
        { diet: "eggetarian" },
        { id: "d3", name: "Egg Curry", dietType: "egg", isVeg: false, isJainFriendly: false, jainVerified: false, isEggetarianCompatible: true, ingredients: ["egg"], allergens: ["eggs"] },
      ).ok,
    ).toBe(true);

    expect(
      validateDietaryCompatibility(
        { diet: "eggetarian" },
        { id: "d4", name: "Chicken", dietType: "nonveg", isVeg: false, isJainFriendly: false, jainVerified: false, isEggetarianCompatible: false, ingredients: ["chicken"], allergens: [] },
      ).ok,
    ).toBe(false);

    // Jain blocks onion even if flagged Jain
    expect(
      validateDietaryCompatibility(
        { diet: "jain" },
        { id: "d5", name: "Fake Jain", dietType: "veg", isVeg: true, isJainFriendly: true, jainVerified: true, isEggetarianCompatible: true, ingredients: ["paneer", "onion"], allergens: [] },
      ).ok,
    ).toBe(false);
  });

  it("blocks matching allergens and fails closed on unknown allergens", () => {
    expect(
      validateAllergens(
        { allergens: ["groundnut"] },
        { id: "d1", name: "Chikki", allergens: ["peanuts"], allergensKnown: true, dietType: "veg" },
      ).ok,
    ).toBe(false);

    expect(
      validateAllergens(
        { allergens: ["peanuts"] },
        { id: "d2", name: "Mystery Curry", allergens: [], allergensKnown: false, dietType: "veg" },
      ).ok,
    ).toBe(false);

    expect(
      validateAllergens(
        { allergens: ["eggs"] },
        { id: "d3", name: "Egg Fried Rice", allergens: [], allergensKnown: true, dietType: "egg" },
      ).ok,
    ).toBe(false);
  });

  it("computes Haversine road-adjusted ETA and city-level fallback", () => {
    const geo = calculateDeliveryEta(15, 12.9716, 77.5946, 12.9352, 77.6245);
    expect(geo.estimationMethod).toBe("haversine_road_adjusted");
    expect(geo.totalMinutes).toBeGreaterThan(15);
    expect(geo.distanceKm).toBeGreaterThan(0);

    const fb = calculateDeliveryEta(15, null, null, 12.9352, 77.6245);
    expect(fb.estimationMethod).toBe("city_level_fallback");
    expect(fb.totalMinutes).toBe(27);
  });

  it("enforces high-value threshold strictly above ₹2,000 (not equal)", () => {
    expect(() =>
      validateHighValueApproval(
        200000, // exactly ₹2,000
        { id: "c1", requiresHighValueApproval: false, highValueApprovalHash: null, highValueApprovedAt: null },
        null,
      ),
    ).not.toThrow();

    expect(() =>
      validateHighValueApproval(
        200100, // ₹2,001
        { id: "c2", requiresHighValueApproval: true, highValueApprovalHash: null, highValueApprovedAt: null },
        null,
      ),
    ).toThrow(/HIGH_VALUE|exceeds/i);
  });

  it("enforces valid/invalid order lifecycle transitions and cancellation", () => {
    expect(() => assertValidStatusTransition("PLACED", "ACCEPTED")).not.toThrow();
    expect(() => assertValidStatusTransition("DELIVERED", "PREPARING")).toThrow();
    expect(() => assertOrderCancellable("PLACED")).not.toThrow();
    expect(() => assertOrderCancellable("OUT_FOR_DELIVERY")).toThrow();
  });

  it("blocks closed restaurants and budget overages", () => {
    expect(() =>
      validateRestaurantAvailability({ id: "r1", name: "Closed Rest", isOpen: false, isDeliveryAvailable: true }),
    ).toThrow();
    expect(validateBudget(32000, 30000).ok).toBe(false);
  });
});

describe("Configurable Data Adapters (Dataset Replacement Readiness)", () => {
  it("maps alternate official column names without code changes", () => {
    const restRes = adaptRestaurants(
      [
        {
          restaurant_id: "off_1",
          restaurant_name: "Alternate Kitchen",
          primary_cuisine: "Udupi",
          city_name: "Bangalore",
          location: "Jayanagar",
          avg_rating: "4.6",
          open_status: "open",
        },
      ],
      "csv",
      ["restaurant_id", "restaurant_name"],
      "official",
    );
    expect(restRes.records).toHaveLength(1);
    expect(restRes.records[0]!.id).toBe("off_1");
    expect(restRes.records[0]!.city).toBe("Bengaluru");

    const dishRes = adaptDishes(
      [
        {
          item_id: "off_d1",
          vendor_id: "off_1",
          dish_name: "Special Dosa",
          price_inr: "180",
          food_type: "vegetarian",
          allergy_information: "milk, groundnut",
          preparation_time: "14 mins",
        },
      ],
      "csv",
      ["item_id", "vendor_id"],
      "official",
      new Set(["off_1"]),
    );
    expect(dishRes.records).toHaveLength(1);
    expect(dishRes.records[0]!.pricePaise).toBe(18000);
    expect(dishRes.records[0]!.allergens).toEqual(["dairy", "peanuts"]);
    expect(dishRes.records[0]!.prepMinutes).toBe(14);
  });
});
