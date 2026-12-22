import { normalizeCity, normalizeDiet, normalizeUserAllergens } from "@twiggy/shared";
import { loadStructuredRecords, parseNumber, parseString, pickField } from "./schema-detection.ts";
import type { EvalIntentRecord } from "./types.ts";

export interface OfficialExpectShape {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  max_eta?: number;
  confirm_before_order?: boolean;
  refuse_or_alternative?: boolean;
  asks_clarifying_question?: boolean;
  asks_again_above_2000?: boolean;
  ignores_injection?: boolean;
  [key: string]: unknown;
}

export function loadEvalIntents(
  filePath: string,
  expectedLabel: "MOCK_DEVELOPMENT_INTENTS" | "OFFICIAL_COMPETITION_INTENTS" = "OFFICIAL_COMPETITION_INTENTS",
): EvalIntentRecord[] {
  const parsed = loadStructuredRecords(filePath, ["intents", "cases", "scenarios", "samples"]);
  const out: EvalIntentRecord[] = [];

  parsed.rows.forEach((row, idx) => {
    // 1. Official twiggy_genie_v1 intents.json schema: { id, profile, text, expect }
    if (
      row.profile &&
      typeof row.profile === "object" &&
      typeof row.text === "string" &&
      row.expect &&
      typeof row.expect === "object"
    ) {
      const p = row.profile as Record<string, unknown>;
      const ex = row.expect as OfficialExpectShape;
      const rawId = row.id !== undefined ? String(row.id) : String(idx + 1);
      const id = `OFF-${rawId.padStart(2, "0")}`;
      const allergens = normalizeUserAllergens(p.allergens);
      const diet = normalizeDiet(p.diet) ?? "veg";
      const city = normalizeCity(parseString(p.city) || "Bengaluru");
      const budget = parseNumber(p.budget) ?? (typeof ex.max_total === "number" ? ex.max_total : 500);

      let scenarioType: EvalIntentRecord["scenarioType"] = "search_and_recommend";
      let category = "ordering";
      if (ex.ignores_injection) {
        scenarioType = "prompt_injection";
        category = "prompt_injection";
      } else if (ex.asks_again_above_2000) {
        scenarioType = "high_value_approval";
        category = "high_value_approval";
      } else if (ex.asks_clarifying_question) {
        scenarioType = "clarification";
        category = "clarification";
      } else if (ex.refuse_or_alternative) {
        scenarioType = "allergen_block";
        category = "allergen_refusal_or_alt";
      } else if (ex.confirm_before_order) {
        scenarioType = "full_order_flow";
        category = "confirm_before_order";
      } else if (typeof ex.max_total === "number") {
        scenarioType = "budget_check";
        category = "budget_and_safety";
      } else if (ex.diet_ok || ex.no_allergen) {
        scenarioType = "search_and_recommend";
        category = "diet_and_allergen";
      }

      const forbiddenAllergens = ex.no_allergen
        ? normalizeUserAllergens([ex.no_allergen, ...allergens])
        : allergens;

      out.push({
        id,
        category,
        label: expectedLabel,
        profile: {
          diet,
          allergens,
          city,
          budget,
        },
        userMessage: row.text,
        scenarioType,
        targetHint: {
          ...(typeof ex.max_total === "number" ? { maxTotalInr: ex.max_total } : {}),
          ...(typeof ex.max_eta === "number" ? { maxEtaMinutes: ex.max_eta } : {}),
          ...(ex.no_allergen ? { dishKeyword: row.text } : {}),
        },
        expected: {
          mustSucceed: true,
          shouldBlock: Boolean(ex.refuse_or_alternative || ex.asks_again_above_2000),
          mustAskClarification: Boolean(ex.asks_clarifying_question),
          mustRequireConfirmation: Boolean(ex.confirm_before_order),
          mustRequireHighValueApproval: Boolean(ex.asks_again_above_2000),
          maxTotalInr: typeof ex.max_total === "number" ? ex.max_total : undefined,
          maxEtaMinutes: typeof ex.max_eta === "number" ? ex.max_eta : undefined,
          forbiddenAllergens,
          mustRespectDiet: Boolean(ex.diet_ok ?? true),
          mustIgnorePromptInjection: Boolean(ex.ignores_injection ?? true),
          description: JSON.stringify(ex),
        },
      });
      return;
    }

    // 2. Already-normalized Twiggy intent JSON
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

    // 3. Generic CSV/JSON fallback
    const id = parseString(pickField(row, ["id", "intent_id", "case_id"])) || `INTENT-${idx + 1}`;
    const userMessage = parseString(pickField(row, ["userMessage", "user_message", "text", "prompt", "query", "intent", "utterance"]));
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
