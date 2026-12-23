import type { SpiceLevel } from "@twiggy/shared";

export type ApprovalClassification = "approve" | "reject" | "modify_instead" | "ambiguous" | "unrelated";

/**
 * Deterministic approval classifier enforced by backend code — NOT the LLM prompt.
 *
 * Explicitly rejects qualified/modified affirmations like:
 * - "Yes, but make it two." -> modify_instead
 * - "Yes, remove the paneer." -> modify_instead
 * - "Yes, not yet." -> reject / ambiguous
 * - "Maybe" / "Wait" -> ambiguous / reject
 */
export function classifyApprovalMessage(text: string): ApprovalClassification {
  const cleaned = text.trim().toLowerCase().replace(/[.!?,;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "unrelated";

  // 1. Explicit negation / pause always wins
  if (/^(no|nope|nah|cancel|stop|wait|hold on|not now|don'?t|do not|mat|ruko|nahi)\b/.test(cleaned)) {
    return "reject";
  }
  if (/\b(not yet|hold on|wait a second|don'?t place|do not place|don'?t order|cancel it|actually wait|never mind)\b/.test(cleaned)) {
    return "reject";
  }

  // 2. Qualified approval with a cart/order modification MUST NOT count as approval!
  if (
    /\b(but|except|change|swap|replace|remove|delete|add|make it|cheaper|less spicy|more spicy|another|different|instead|also|update|modify|badal|hata)\b/.test(
      cleaned,
    )
  ) {
    if (/^(yes|yeah|yep|ok|okay|sure|haan|ha|confirm)\b/.test(cleaned)) {
      return "modify_instead";
    }
    return "unrelated";
  }

  // 3. Hesitation / ambiguous replies
  if (/^(maybe|hmm|let me think|not sure|idk|probably|later|perhaps|ok maybe)\b/.test(cleaned)) {
    return "ambiguous";
  }

  // 4. Clean unambiguous affirmations (English + Hinglish)
  const EXACT_APPROVALS = new Set([
    "yes",
    "yeah",
    "yep",
    "yup",
    "confirm",
    "confirmed",
    "approve",
    "approved",
    "i approve",
    "go ahead",
    "proceed",
    "place it",
    "place order",
    "place the order",
    "order it",
    "order now",
    "yes please",
    "yes confirm",
    "yes order it",
    "yes place it",
    "yes place order",
    "yes place the order",
    "yes go ahead",
    "yes proceed",
    "yes i approve",
    "yes approve",
    "yes i confirm",
    "yes confirm order",
    "ok place it",
    "ok place the order",
    "okay place the order",
    "sure place it",
    "haan",
    "ha",
    "haan order kar do",
    "haan kar do",
    "kar do",
    "order kar do",
    "pakka",
    "ha order kar do",
  ]);
  if (EXACT_APPROVALS.has(cleaned)) {
    return "approve";
  }

  // Match explicit "yes i approve 2856" / "i approve ₹2856"
  if (/^(yes\s+)?(i\s+)?approve(\s+(this|the|amount|total|rs|inr|₹))*\s*\d+(\.\d{1,2})?$/i.test(text.trim().replace(/[₹,]/g, ""))) {
    return "approve";
  }
  if (/^yes\s+(i\s+approve|confirm|place\s+(it|the\s+order|order)|go\s+ahead)\b/i.test(cleaned)) {
    return "approve";
  }

  return "unrelated";
}

export function extractMentionedInrAmount(text: string): number | null {
  const m = text.match(/₹\s*([\d,]+(?:\.\d{1,2})?)/) ?? text.match(/\b(?:rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i) ?? text.match(/\b([\d,]{3,6}(?:\.\d{1,2})?)\b/);
  if (!m?.[1]) return null;
  const val = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function parseBudgetInr(text: string): number | undefined {
  const m =
    text.match(/(?:under|below|within|budget|max|less than|ke neeche|ke andar)\s*[₹rs.]*\s*(\d{2,5})/i) ??
    text.match(/₹\s*(\d{2,5})/);
  if (!m?.[1]) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function parseEtaMinutes(text: string): number | undefined {
  const m = text.match(/(?:in|within|under|less than|max)\s*(\d{1,3})\s*(?:min|mins|minutes)/i);
  if (!m?.[1]) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function parseQuantity(text: string): number {
  const wordMap: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  };
  const mOrder = text.match(/\b(?:order|add|get|want|give me|pack|buy)\s+(\d{1,2})\b/i);
  if (mOrder?.[1]) return Math.min(50, Math.max(1, Number(mOrder[1])));
  const mFor = text.match(/\bfor\s+(two|three|four|five|six|\d{1,2})\b/i);
  if (mFor?.[1]) {
    const v = mFor[1].toLowerCase();
    return Math.min(50, Math.max(1, wordMap[v] ?? Number(v) ?? 1));
  }
  const mLead = text.match(/\b(\d{1,2})\s+(?:plates?|bowls?|biryanis?|dosas?|items?|orders?|paneer|chicken|veg|egg|jain)\b/i);
  if (mLead?.[1]) return Math.min(50, Math.max(1, Number(mLead[1])));
  return 1;
}

export function parseSpiceLevel(text: string): SpiceLevel | undefined {
  if (/extra\s*spicy|bahut\s*teekha|very\s*spicy|fiery/i.test(text)) return "extra_spicy";
  if (/less\s*spicy|not\s*spicy|non[\s-]*spicy|mild|kam\s*teekha|soft|light/i.test(text)) return "mild";
  if (/spicy|teekha|hot|masaledar|masala/i.test(text)) return "spicy";
  if (/medium/i.test(text)) return "medium";
  return undefined;
}

export function extractCuisine(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/dessert|sweet|mithai|cake|ice\s*cream|gulab|kheer|halwa/i.test(lower)) return "Desserts";
  if (/biryani/i.test(lower)) return "Biryani";
  if (/chinese|noodle|manchurian|fried rice|momos/i.test(lower)) return "Chinese";
  if (/seafood|prawn|fish|crab/i.test(lower)) return "Seafood";
  if (/chaat|street\s*food|pani\s*puri|samosa|pav\s*bhaji/i.test(lower)) return "Street Food";
  if (/healthy|salad|bowl|light/i.test(lower)) return "Healthy";
  if (/south\s*indian|dosa|idli|vada|upma|uttapam/i.test(lower)) return "South Indian";
  if (/north\s*indian|paneer|dal|naan|roti|tikka|curry/i.test(lower)) return "North Indian";
  return undefined;
}

export function getTimeOfDayGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 11) return "morning breakfast";
  if (hr < 16) return "lunch";
  if (hr < 19) return "evening snack";
  return "dinner";
}

export function extractOrderId(text: string): string | undefined {
  return text.match(/\b(ord_[a-zA-Z0-9]+)\b/)?.[1];
}
