import {
  ALLERGEN_SYNONYMS,
  SUPPORTED_CITIES,
  type CityConfig,
  type Diet,
  type DishDiet,
  type SpiceLevel,
} from "./constants.ts";

export function cleanToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function normalizeDiet(raw: unknown): Diet | null {
  if (typeof raw !== "string") return null;
  const t = cleanToken(raw);
  if (["veg", "vegetarian", "pure veg", "v"].includes(t)) return "veg";
  if (["jain", "jain friendly", "pure jain", "no onion no garlic"].includes(t)) return "jain";
  if (["egg", "eggetarian", "ovo vegetarian", "veg with egg", "ovo"].includes(t)) return "eggetarian";
  if (["nonveg", "non veg", "non vegetarian", "meat", "nv"].includes(t)) return "nonveg";
  return null;
}

export function normalizeDishDiet(raw: unknown): DishDiet | null {
  if (typeof raw === "boolean") {
    return raw ? "veg" : "nonveg";
  }
  if (typeof raw !== "string") return null;
  const t = cleanToken(raw);
  if (["veg", "vegetarian", "pure veg", "true", "yes", "v", "plant based", "vegan"].includes(t)) return "veg";
  if (["egg", "eggetarian", "contains egg", "ovo", "e"].includes(t)) return "egg";
  if (["nonveg", "non veg", "non vegetarian", "false", "no", "meat", "chicken", "mutton", "fish", "seafood", "nv"].includes(t)) {
    return "nonveg";
  }
  return null;
}

export function normalizeAllergen(raw: string): string | null {
  const cleaned = cleanToken(raw);
  if (!cleaned || ["none", "nil", "na", "n/a", "no allergens", "allergen free", "free"].includes(cleaned)) {
    return null;
  }
  const direct = ALLERGEN_SYNONYMS[cleaned];
  if (direct) return direct;
  // Also try underscore version
  const underscored = cleaned.replace(/\s+/g, "_");
  const underDirect = ALLERGEN_SYNONYMS[underscored];
  if (underDirect) return underDirect;
  // Check substring match for common phrases like "contains peanuts"
  for (const [key, canonical] of Object.entries(ALLERGEN_SYNONYMS)) {
    if (key.length >= 4 && new RegExp(`\\b${escapeRegex(key)}\\b`, "i").test(cleaned)) {
      return canonical;
    }
  }
  return underscored;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Returns:
 * - `known: false, allergens: []` when allergen metadata is missing/null/undefined/"unknown" (FAIL CLOSED!)
 * - `known: true, allergens: string[]` when allergen metadata was explicitly supplied (including explicit empty array or "none")
 */
export function normalizeAllergenMetadata(raw: unknown): { known: boolean; allergens: string[] } {
  if (raw === null || raw === undefined) {
    return { known: false, allergens: [] };
  }
  if (Array.isArray(raw)) {
    const out = new Set<string>();
    for (const item of raw) {
      if (typeof item !== "string") continue;
      if (/unknown|tbd|unspecified|unverified/i.test(item)) {
        return { known: false, allergens: [] };
      }
      const norm = normalizeAllergen(item);
      if (norm) out.add(norm);
    }
    return { known: true, allergens: [...out].sort() };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { known: false, allergens: [] };
    }
    if (/^(unknown|tbd|unspecified|unverified|\?)$/i.test(trimmed)) {
      return { known: false, allergens: [] };
    }
    if (/^(none|nil|no allergens|allergen[- ]free|\[\])$/i.test(trimmed)) {
      return { known: true, allergens: [] };
    }
    // Try JSON array string from CSV cells
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return normalizeAllergenMetadata(parsed);
        }
      } catch {
        // fall through to delimiter split
      }
    }
    const parts = trimmed.split(/[,;|/]+/).map((p) => p.trim()).filter(Boolean);
    const out = new Set<string>();
    for (const part of parts) {
      if (/unknown|unverified/i.test(part)) {
        return { known: false, allergens: [] };
      }
      const norm = normalizeAllergen(part);
      if (norm) out.add(norm);
    }
    return { known: true, allergens: [...out].sort() };
  }
  return { known: false, allergens: [] };
}

export function normalizeUserAllergens(raw: unknown): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,;|]+/)
      : [];
  const out = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string") continue;
    const norm = normalizeAllergen(item);
    if (norm) out.add(norm);
  }
  return [...out].sort();
}

export function normalizeSpiceLevel(raw: unknown): SpiceLevel | null {
  if (typeof raw === "number") {
    if (raw <= 1) return "mild";
    if (raw === 2) return "medium";
    if (raw === 3) return "spicy";
    return "extra_spicy";
  }
  if (typeof raw !== "string") return null;
  const t = cleanToken(raw);
  if (["0", "1", "mild", "low", "sweet", "no spice", "none", "non spicy"].includes(t)) return "mild";
  if (["2", "medium", "moderate", "med", "balanced"].includes(t)) return "medium";
  if (["3", "spicy", "hot", "high"].includes(t)) return "spicy";
  if (["4", "5", "extra spicy", "very spicy", "fiery", "extreme", "very hot"].includes(t)) return "extra_spicy";
  return null;
}

export function spiceRank(level: SpiceLevel | string | null | undefined): number {
  switch (level) {
    case "mild": return 1;
    case "medium": return 2;
    case "spicy": return 3;
    case "extra_spicy": return 4;
    default: return 2;
  }
}

export function findCityConfig(rawCity: string | null | undefined): CityConfig | null {
  if (!rawCity) return null;
  const t = cleanToken(rawCity);
  for (const city of SUPPORTED_CITIES) {
    if (city.name.toLowerCase() === t || city.aliases.includes(t)) {
      return city;
    }
  }
  return null;
}

export function normalizeCity(rawCity: string | null | undefined): string {
  if (!rawCity || !rawCity.trim()) return "Bengaluru";
  const matched = findCityConfig(rawCity);
  if (matched) return matched.name;
  return rawCity
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

export function normalizeBoolean(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1 ? true : raw === 0 ? false : null;
  if (typeof raw === "string") {
    const t = cleanToken(raw);
    if (["true", "yes", "y", "1", "open", "available"].includes(t)) return true;
    if (["false", "no", "n", "0", "closed", "unavailable"].includes(t)) return false;
  }
  return null;
}

export function normalizeStringArray(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .filter((x): x is string => typeof x === "string")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return normalizeStringArray(parsed);
      } catch {
        // ignore
      }
    }
    return trimmed.split(/[,;|]+/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}
