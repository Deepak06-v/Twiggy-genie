import {
  inrToPaise,
  JAIN_RESTRICTED_INGREDIENTS,
  normalizeAllergenMetadata,
  normalizeBoolean,
  normalizeDishDiet,
  normalizeSpiceLevel,
  normalizeStringArray,
  type DatasetMode,
} from "@twiggy/shared";
import { parseNumber, parseString, pickField } from "./schema-detection.ts";
import type {
  AdaptationIssue,
  AdaptationResult,
  FieldMappingConfig,
  NormalizedDish,
} from "./types.ts";

const ID_KEYS = ["id", "dish_id", "dishId", "item_id", "sku"] as const;
const REST_ID_KEYS = ["restaurant_id", "restaurantId", "rest_id", "outlet_id", "vendor_id"] as const;
const NAME_KEYS = ["name", "dish_name", "dishName", "item_name", "title"] as const;
const DESC_KEYS = ["description", "dish_description", "desc", "details", "summary"] as const;
const CUISINE_KEYS = ["cuisine", "category", "dish_category"] as const;
const PRICE_KEYS = ["price_inr", "priceInr", "price", "cost", "amount_inr", "mrp", "price_paise"] as const;
const DIET_KEYS = ["veg_type", "vegType", "diet_type", "dietType", "food_type", "dietary_classification", "diet", "type", "veg_nonveg"] as const;
const IS_VEG_KEYS = ["is_veg", "isVeg", "veg", "vegetarian"] as const;
const JAIN_KEYS = ["is_jain_friendly", "isJainFriendly", "jain_friendly", "jainFriendly", "jain", "pure_jain"] as const;
const JAIN_VERIFIED_KEYS = ["jain_verified", "jainVerified"] as const;
const EGG_KEYS = ["is_eggetarian_compatible", "isEggetarianCompatible", "contains_egg", "has_egg"] as const;
const SPICE_KEYS = ["spice_level", "spiceLevel", "spice", "spiciness", "heat_level"] as const;
const ALLERGEN_KEYS = ["allergens", "allergy_information", "allergen_info", "allergy_info", "contains_allergens"] as const;
const INGREDIENT_KEYS = ["ingredients", "ingredient_list", "key_ingredients"] as const;
const PREP_KEYS = ["prep_minutes", "prepMinutes", "prep_time", "preparation_time", "prep_time_minutes", "cooking_time"] as const;
const AVAIL_KEYS = ["is_available", "isAvailable", "available", "in_stock"] as const;
const RATING_KEYS = ["rating", "dish_rating", "avg_rating", "stars"] as const;

export function adaptDishes(
  rows: Record<string, unknown>[],
  detectedFormat: "json" | "csv",
  detectedFields: string[],
  datasetSource: DatasetMode,
  validRestaurantIds: Set<string>,
  mappings?: FieldMappingConfig["dishes"],
): AdaptationResult<NormalizedDish> {
  const records: NormalizedDish[] = [];
  const issues: AdaptationIssue[] = [];
  const duplicates: string[] = [];
  const seenIds = new Set<string>();

  rows.forEach((row, index) => {
    const rawId = parseString(pickField(row, ID_KEYS, mappings?.id));
    const restaurantId = parseString(pickField(row, REST_ID_KEYS, mappings?.restaurantId));
    const name = parseString(pickField(row, NAME_KEYS, mappings?.name));

    if (!rawId) {
      issues.push({ index, reason: "Missing dish ID", severity: "rejected" });
      return;
    }
    if (!restaurantId) {
      issues.push({ index, id: rawId, reason: "Missing restaurant_id on dish", severity: "rejected" });
      return;
    }
    if (!name) {
      issues.push({ index, id: rawId, reason: "Missing dish name", severity: "rejected" });
      return;
    }
    if (seenIds.has(rawId)) {
      duplicates.push(rawId);
      issues.push({ index, id: rawId, reason: `Duplicate dish ID: ${rawId}`, severity: "rejected" });
      return;
    }
    if (validRestaurantIds.size > 0 && !validRestaurantIds.has(restaurantId)) {
      issues.push({
        index,
        id: rawId,
        reason: `Orphan dish references unknown restaurant_id=${restaurantId}`,
        severity: "rejected",
      });
      return;
    }

    // Price parsing (respect explicit price_paise vs INR)
    let pricePaise: number | null = null;
    if (row.price_paise !== undefined && row.price_paise !== null && row.price_paise !== "") {
      const p = parseNumber(row.price_paise);
      if (p !== null && p >= 0) pricePaise = Math.round(p);
    } else {
      const rawPrice = parseNumber(pickField(row, PRICE_KEYS, mappings?.priceInr ?? mappings?.pricePaise));
      if (rawPrice !== null && rawPrice >= 0) pricePaise = inrToPaise(rawPrice);
    }
    if (pricePaise === null) {
      issues.push({ index, id: rawId, reason: "Missing or invalid dish price", severity: "rejected" });
      return;
    }

    // Structured dietary classification — NEVER infer from name/description!
    const rawDietField = pickField(row, DIET_KEYS, mappings?.foodType ?? mappings?.dietary ?? mappings?.dietType);
    const rawIsVeg = pickField(row, IS_VEG_KEYS, mappings?.isVeg);
    const rawContainsEgg = pickField(row, ["contains_egg", "has_egg"]);

    let dietType = normalizeDishDiet(rawDietField);
    if (!dietType && rawIsVeg !== undefined && rawIsVeg !== "") {
      const isVegBool = normalizeBoolean(rawIsVeg);
      if (isVegBool === true) dietType = "veg";
      else if (isVegBool === false) {
        dietType = normalizeBoolean(rawContainsEgg) === true ? "egg" : "nonveg";
      }
    }
    if (dietType === "veg" && normalizeBoolean(rawContainsEgg) === true) {
      // Structured egg flag overrides veg!
      dietType = "egg";
    }
    if (dietType === null) {
      issues.push({
        index,
        id: rawId,
        reason: "Missing/ambiguous dietary metadata; stored as null (guardrails will fail closed for restricted diets)",
        severity: "warning",
      });
    }

    const isVeg = dietType === null ? null : dietType === "veg";
    const isEggetarianCompatible =
      normalizeBoolean(pickField(row, EGG_KEYS, mappings?.isEggetarianCompatible)) ??
      (dietType === null ? null : dietType === "veg" || dietType === "egg");

    const ingredients = normalizeStringArray(pickField(row, INGREDIENT_KEYS, mappings?.ingredients));
    const allergenMeta = normalizeAllergenMetadata(pickField(row, ALLERGEN_KEYS, mappings?.allergens));

    if (!allergenMeta.known) {
      issues.push({
        index,
        id: rawId,
        reason: "Allergen metadata missing/unknown; stored with allergensKnown=false (fail-closed for allergen users)",
        severity: "warning",
      });
    }

    // If ingredients explicitly contain egg and allergensKnown is true, enrich allergen check defensively
    const allergens = new Set(allergenMeta.allergens);
    if (dietType === "egg" && allergenMeta.known) {
      allergens.add("eggs");
    }

    // Jain verification: requires structured flag AND vegetarian AND no Jain-restricted ingredients
    const rawJainFlag = normalizeBoolean(pickField(row, JAIN_KEYS, mappings?.isJainFriendly));
    const rawJainVerified = normalizeBoolean(pickField(row, JAIN_VERIFIED_KEYS, mappings?.jainVerified));
    const lowerIngredients = ingredients.map((i) => i.toLowerCase());
    const hasRestrictedJainIngredient = lowerIngredients.some((ing) =>
      JAIN_RESTRICTED_INGREDIENTS.some((bad) => new RegExp(`\\b${bad}\\b`, "i").test(ing)),
    );
    const hasNonVegAllergen = allergens.has("eggs") || allergens.has("fish") || allergens.has("shellfish");

    let jainVerified = rawJainVerified ?? rawJainFlag === true;
    let isJainFriendly = rawJainFlag === true && dietType === "veg" && !hasRestrictedJainIngredient && !hasNonVegAllergen;
    if (rawJainFlag === true && !isJainFriendly) {
      jainVerified = false;
      issues.push({
        index,
        id: rawId,
        reason: "Dish marked Jain-friendly but failed structured ingredient/diet verification; marked unsafe for Jain",
        severity: "warning",
      });
    }

    const rawSpiceVal = pickField(row, SPICE_KEYS, mappings?.spiceLevel);
    const numericSpice = parseNumber(rawSpiceVal);
    const spiceLevel = normalizeSpiceLevel(numericSpice ?? rawSpiceVal) ?? "medium";
    const prepRaw = parseNumber(pickField(row, PREP_KEYS, mappings?.prepTime ?? mappings?.prepMinutes));
    const prepMinutes = prepRaw && prepRaw > 0 ? Math.round(prepRaw) : 20;
    const isAvailable = normalizeBoolean(pickField(row, AVAIL_KEYS, mappings?.isAvailable)) ?? true;
    const ratingRaw = parseNumber(pickField(row, RATING_KEYS, mappings?.rating));
    const rating = ratingRaw === null ? null : Math.min(5, Math.max(0, Math.round(ratingRaw * 10) / 10));

    const description = parseString(pickField(row, DESC_KEYS, mappings?.description));
    const cuisine = parseString(pickField(row, CUISINE_KEYS, mappings?.cuisine)) || null;
    const rawMeta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};

    seenIds.add(rawId);
    records.push({
      id: rawId,
      restaurantId,
      name,
      description,
      cuisine,
      pricePaise,
      dietType,
      isVeg,
      isJainFriendly,
      jainVerified,
      isEggetarianCompatible,
      spiceLevel,
      allergens: [...allergens].sort(),
      allergensKnown: allergenMeta.known,
      ingredients,
      prepMinutes,
      isAvailable,
      rating,
      metadata: {
        ...rawMeta,
        ...(numericSpice !== null ? { spiceLevelNumeric: Math.round(numericSpice) } : {}),
      },
      datasetSource,
    });
  });

  return { records, issues, duplicates, detectedFormat, detectedFields };
}
