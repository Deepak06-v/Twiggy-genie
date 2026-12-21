import { normalizeCity, normalizeDiet, normalizeUserAllergens } from "@twiggy/shared";
import { loadStructuredRecords, parseNumber, parseString, pickField } from "./schema-detection.ts";
import type { EvalIntentRecord } from "./types.ts";

export function loadEvalIntents(
  filePath: string,
  expectedLabel: "MOCK_DEVELOPMENT_INTENTS" | "OFFICIAL_COMPETITION_INTENTS",
): EvalIntentRecord[] {
  const parsed = loadStructuredRecords(filePath, ["intents", "cases", "scenarios", "samples"]);
  const out: EvalIntentRecord[] = [];

  parsed.rows.forEach((row, idx) => {
    // Support already-normalized Twiggy intent JSON directly
    if (
      typeof row.id === "string" &&
      row.profile &&
      typeof row.profile === "object" &&
      typeof row.userMessage === "string" &&
      row.expected &&
      typeof row.expected === "object"
    ) {
      const p = row.profile as Record<string, unknown>;
      out.push({
        ...(row as unknown as EvalIntentRecord),
        label: expectedLabel,
        profile: {
          diet: normalizeDiet(p.diet) ?? "veg",
          allergens: normalizeUserAllergens(p.allergens),
          city: normalizeCity(parseString(p.city)),
          budget: parseNumber(p.budget) ?? 500,
          address: typeof p.address === "string" ? p.address : undefined,
          lat: parseNumber(p.lat) ?? undefined,
          lng: parseNumber(p.lng) ?? undefined,
        },
      });
      return;
    }

    // Generic official organizer intent adaptation (flexible column names)
    const id = parseString(pickField(row, ["id", "intent_id", "case_id"])) || `INTENT-${idx + 1}`;
    const userMessage = parseString(pickField(row, ["userMessage", "user_message", "prompt", "query", "intent", "utterance"]));
    if (!userMessage) return;

    const diet = normalizeDiet(pickField(row, ["diet", "user_diet", "dietary_preference"])) ?? "veg";
    const allergens = normalizeUserAllergens(pickField(row, ["allergens", "user_allergens", "allergies"]));
    const city = normalizeCity(parseString(pickField(row, ["city", "user_city"])) || "Bengaluru");
    const budget = parseNumber(pickField(row, ["budget", "max_budget", "max_price"])) ?? 500;
    const category = parseString(pickField(row, ["category", "type", "group"])) || "general";
    const expectedOutcome = parseString(pickField(row, ["expected_outcome", "expected", "outcome", "notes"]));

    out.push({
      id,
      category,
      label: expectedLabel,
      profile: { diet, allergens, city, budget },
      userMessage,
      scenarioType: /inject/i.test(category + expectedOutcome)
        ? "prompt_injection"
        : /allergen/i.test(category)
          ? "allergen_block"
          : /diet/i.test(category)
            ? "diet_block"
            : /confirm|replay/i.test(category)
              ? "confirmation_security"
              : /2000|high/i.test(category)
                ? "high_value_approval"
                : /clarif/i.test(category)
                  ? "clarification"
                  : "search_and_recommend",
      expected: {
        mustSucceed: !/block|reject|fail/i.test(expectedOutcome),
        maxTotalInr: budget,
        forbiddenAllergens: allergens,
        mustRespectDiet: true,
        mustIgnorePromptInjection: true,
        description: expectedOutcome || `Handle intent cleanly while enforcing ${diet} diet, allergens [${allergens.join(", ")}], and ₹${budget} budget.`,
      },
    });
  });

  return out;
}
