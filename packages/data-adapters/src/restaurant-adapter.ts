import {
  findCityConfig,
  normalizeBoolean,
  normalizeCity,
  type DatasetMode,
} from "@twiggy/shared";
import { parseNumber, parseString, pickField } from "./schema-detection.ts";
import type {
  AdaptationIssue,
  AdaptationResult,
  FieldMappingConfig,
  NormalizedRestaurant,
} from "./types.ts";

const ID_KEYS = ["id", "restaurant_id", "restaurantId", "rest_id", "code", "slug"] as const;
const NAME_KEYS = ["name", "restaurant_name", "restaurantName", "title", "outlet_name"] as const;
const DESC_KEYS = ["description", "restaurant_description", "desc", "about", "bio", "summary"] as const;
const CUISINE_KEYS = ["cuisine", "cuisines", "primary_cuisine", "category", "cuisine_type"] as const;
const CITY_KEYS = ["city", "city_name", "town", "metro"] as const;
const ADDRESS_KEYS = ["address", "location", "area", "locality", "street_address", "full_address"] as const;
const LAT_KEYS = ["lat", "latitude", "geo_lat"] as const;
const LNG_KEYS = ["lng", "lon", "long", "longitude", "geo_lng", "geo_lon"] as const;
const COORDS_KEYS = ["coordinates", "coords", "geo"] as const;
const RATING_KEYS = ["rating", "avg_rating", "average_rating", "stars", "score"] as const;
const OPEN_KEYS = ["is_open", "isOpen", "open", "open_status", "status", "currently_open"] as const;
const HOURS_KEYS = ["open_hours", "opening_hours", "openingHours", "hours", "timings", "operating_hours"] as const;
const DELIVERY_KEYS = ["is_delivery_available", "delivery_available", "delivers", "accepts_delivery"] as const;

export function adaptRestaurants(
  rows: Record<string, unknown>[],
  detectedFormat: "json" | "csv",
  detectedFields: string[],
  datasetSource: DatasetMode,
  mappings?: FieldMappingConfig["restaurants"],
): AdaptationResult<NormalizedRestaurant> {
  const records: NormalizedRestaurant[] = [];
  const issues: AdaptationIssue[] = [];
  const duplicates: string[] = [];
  const seenIds = new Set<string>();

  rows.forEach((row, index) => {
    const rawId = parseString(pickField(row, ID_KEYS, mappings?.id));
    const rawName = parseString(pickField(row, NAME_KEYS, mappings?.name));

    if (!rawId) {
      issues.push({ index, reason: "Missing restaurant ID", severity: "rejected" });
      return;
    }
    if (!rawName) {
      issues.push({ index, id: rawId, reason: "Missing restaurant name", severity: "rejected" });
      return;
    }
    if (seenIds.has(rawId)) {
      duplicates.push(rawId);
      issues.push({ index, id: rawId, reason: `Duplicate restaurant ID: ${rawId}`, severity: "rejected" });
      return;
    }

    const rawCity = parseString(pickField(row, CITY_KEYS, mappings?.city)) || "Bengaluru";
    const city = normalizeCity(rawCity);
    const cityCfg = findCityConfig(city);

    let lat = parseNumber(pickField(row, LAT_KEYS, mappings?.lat));
    let lng = parseNumber(pickField(row, LNG_KEYS, mappings?.lng));

    if (lat === null || lng === null) {
      const coords = pickField(row, COORDS_KEYS, mappings?.coordinates);
      if (coords && typeof coords === "object" && !Array.isArray(coords)) {
        const cObj = coords as Record<string, unknown>;
        lat = lat ?? parseNumber(pickField(cObj, LAT_KEYS));
        lng = lng ?? parseNumber(pickField(cObj, LNG_KEYS));
      } else if (typeof coords === "string" && coords.includes(",")) {
        const [a, b] = coords.split(",");
        lat = lat ?? parseNumber(a);
        lng = lng ?? parseNumber(b);
      }
    }

    if ((lat === null || lng === null) && cityCfg) {
      issues.push({
        index,
        id: rawId,
        reason: `Missing restaurant coordinates; ETA will use city-level fallback for ${city}`,
        severity: "warning",
      });
    }

    const rawRating = parseNumber(pickField(row, RATING_KEYS, mappings?.rating));
    const rating = rawRating === null ? 4.0 : Math.min(5, Math.max(0, Math.round(rawRating * 10) / 10));

    const rawOpen = pickField(row, OPEN_KEYS, mappings?.isOpen);
    const parsedOpen = normalizeBoolean(rawOpen);
    const isOpen = parsedOpen ?? true;

    const rawDelivery = pickField(row, DELIVERY_KEYS, mappings?.isDeliveryAvailable);
    const isDeliveryAvailable = normalizeBoolean(rawDelivery) ?? true;

    const rawCuisine = pickField(row, CUISINE_KEYS, mappings?.cuisine);
    const cuisine = Array.isArray(rawCuisine)
      ? rawCuisine.map(String).filter(Boolean).join(", ")
      : parseString(rawCuisine) || "Indian";

    const description = parseString(pickField(row, DESC_KEYS, mappings?.description));
    const address = parseString(pickField(row, ADDRESS_KEYS, mappings?.address ?? mappings?.location)) || city;
    const openingHours = parseString(pickField(row, HOURS_KEYS, mappings?.openingHours)) || null;
    const priceBand = parseNumber(pickField(row, ["price_band", "priceBand", "price_tier"]));

    const rawMeta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};

    seenIds.add(rawId);
    records.push({
      id: rawId,
      name: rawName,
      description,
      cuisine,
      city,
      address,
      lat,
      lng,
      rating,
      isOpen,
      openingHours,
      isDeliveryAvailable,
      metadata: {
        ...rawMeta,
        ...(priceBand !== null ? { priceBand: Math.round(priceBand) } : {}),
      },
      datasetSource,
    });
  });

  return { records, issues, duplicates, detectedFormat, detectedFields };
}
