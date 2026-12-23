import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type {
  CartView,
  GenieStreamEvent,
  OrderPreviewResult,
  PublicUser,
  RestaurantSummary,
  SpiceLevel,
  ToolTraceItem,
  UserPreferenceSummary,
} from "@twiggy/shared";
import { dispatchMcpTool } from "../tools/dispatcher.ts";
import { formatPreviewReply } from "../llm/prompts.ts";
import {
  extractCuisine,
  getTimeOfDayGreeting,
  parseBudgetInr,
  parseEtaMinutes,
  parseQuantity,
  parseSpiceLevel,
} from "./parser.ts";

export interface DeterministicTurnResult {
  reply: string;
  cart: CartView | null;
  preview: OrderPreviewResult | null;
  nextLastRestId: string | null;
  nextLastDishId: string | null;
  cartModified: boolean;
  browsed: boolean;
}

/**
 * Deterministic MCP-planner fallback used ONLY when no LLM_API_KEY is configured
 * or for fast offline regression evaluations. Calls the exact same allowlisted
 * dispatcher as the LLM (caller: "llm").
 */
export async function runDeterministicTurn(params: {
  mcpClient: Client;
  user: PublicUser;
  prefs: UserPreferenceSummary;
  message: string;
  lastRestaurantId: string | null;
  lastDishId: string | null;
  traces: ToolTraceItem[];
  emit: (e: GenieStreamEvent) => void;
}): Promise<DeterministicTurnResult> {
  const { mcpClient, user, prefs, message, traces, emit } = params;
  const lower = message.toLowerCase().trim();
  let cart: CartView | null = null;
  let preview: OrderPreviewResult | null = null;
  let nextLastRestId = params.lastRestaurantId;
  let nextLastDishId = params.lastDishId;
  let cartModified = false;
  let browsed = false;

  // 1. Multi-turn: "make it two" / quantity edit
  if (/\b(make it (two|2|three|3|four|4)|double it|do kar do|quantity|add one more|ek aur)\b/i.test(lower)) {
    const viewRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "view_cart", label: "Reading your cart", rawArgs: {}, traces, emit });
    cart = (viewRes.data.cart as CartView | undefined) ?? null;

    if ((!cart || cart.items.length === 0) && nextLastDishId) {
      const qty = /three|3|teen/i.test(lower) ? 3 : /four|4|char/i.test(lower) ? 4 : 2;
      const addRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "add_to_cart", label: `Adding ×${qty}`, rawArgs: { dish_id: nextLastDishId, quantity: qty }, traces, emit });
      if (!addRes.isError) {
        cart = addRes.data.cart as CartView;
        cartModified = true;
        emit({ type: "cart_update", cart });
        const prevRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "preview_order", label: "Generating order preview", rawArgs: {}, traces, emit });
        if (!prevRes.isError) {
          preview = prevRes.data.preview as OrderPreviewResult;
          emit({ type: "preview", preview });
          return { reply: `Added **${qty}× ${cart.items[0]?.name ?? "your dish"}**.\n\n${formatPreviewReply(preview)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
        }
      }
      return { reply: `Couldn't add item: ${String(addRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    if (!cart || cart.items.length === 0) {
      return { reply: "Your cart is empty right now — which dish would you like me to add first?", cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    if (cart.items.length > 1 && !nextLastDishId) {
      return { reply: `You have ${cart.items.length} items (${cart.items.map((i) => i.name).join(", ")}). Which one should I change?`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    const targetItem = cart.items.find((i) => i.dishId === nextLastDishId) ?? cart.items[cart.items.length - 1]!;
    const newQty = /two|2|\bdo\b/i.test(lower) ? 2 : /three|3|teen/i.test(lower) ? 3 : /four|4|char/i.test(lower) ? 4 : /double/i.test(lower) ? targetItem.quantity * 2 : targetItem.quantity + 1;
    const updRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "update_cart_item", label: `Updating ${targetItem.name} to ×${newQty}`, rawArgs: { dish_id: targetItem.dishId, quantity: newQty }, traces, emit });
    if (updRes.isError) return { reply: `Couldn't update quantity: ${String(updRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    cart = updRes.data.cart as CartView;
    cartModified = true;
    emit({ type: "cart_update", cart });
    const prevRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "preview_order", label: "Refreshing order preview", rawArgs: {}, traces, emit });
    if (!prevRes.isError) {
      preview = prevRes.data.preview as OrderPreviewResult;
      emit({ type: "preview", preview });
      return { reply: `Updated **${targetItem.name}** to **×${newQty}** (previous confirmation invalidated).\n\n${formatPreviewReply(preview)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    return { reply: `Updated **${targetItem.name}** to **×${newQty}**, but preview returned: ${String(prevRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
  }

  // 2. Remove item
  if (/\b(remove|delete|hata do|clear cart|empty cart)\b/i.test(lower)) {
    const viewRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "view_cart", label: "Reading your cart", rawArgs: {}, traces, emit });
    cart = (viewRes.data.cart as CartView | undefined) ?? null;
    if (!cart || cart.items.length === 0) {
      return { reply: "Your cart is already empty.", cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    const targetIdx = /second|2nd/i.test(lower) ? 1 : /first|1st/i.test(lower) ? 0 : cart.items.length - 1;
    const target = cart.items[Math.min(targetIdx, cart.items.length - 1)]!;
    const remRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "remove_from_cart", label: `Removing ${target.name}`, rawArgs: { dish_id: target.dishId }, traces, emit });
    cart = remRes.data.cart as CartView;
    cartModified = true;
    emit({ type: "cart_update", cart });
    return { reply: `Removed **${target.name}** from your cart (previous preview invalidated).`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
  }

  // 3. Swap dish
  if (/\b(swap|replace|change|badal|less spicy|cheaper|sasta|mild)\b/i.test(lower) && nextLastRestId) {
    const viewRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "view_cart", label: "Checking current cart", rawArgs: {}, traces, emit });
    cart = (viewRes.data.cart as CartView | undefined) ?? null;
    const wantCheaper = /cheaper|sasta|lower price/i.test(lower);
    const wantMild = /less spicy|mild|kam teekha|not spicy/i.test(lower);
    if (!cart || cart.items.length === 0) {
      return { reply: "Your cart is empty right now. Tell me what you'd like to order!", cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    const oldItem = cart.items.find((i) => /paneer/i.test(lower) && /paneer/i.test(i.name)) ?? cart.items[cart.items.length - 1]!;
    const menuRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "get_menu", label: "Finding safer replacement", rawArgs: { restaurant_id: nextLastRestId, safe_only: true }, traces, emit });
    browsed = true;
    const dishes = ((menuRes.data.dishes ?? []) as Array<{ id: string; name: string; priceInr: number; spiceLevel: SpiceLevel; compatibility: { allowedForUser: boolean } }>).filter((d) => d.id !== oldItem.dishId && d.compatibility.allowedForUser);
    let replacement = wantMild ? (dishes.find((d) => d.spiceLevel === "mild") ?? dishes[0]) : dishes[0];
    if (wantCheaper) {
      const cheaper = dishes.filter((d) => d.priceInr < oldItem.unitPriceInr).sort((a, b) => a.priceInr - b.priceInr);
      if (cheaper[0]) replacement = cheaper[0];
    }
    if (!replacement) {
      return { reply: `Couldn't find another safe alternative at this restaurant for your ${user.diet} profile.`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "remove_from_cart", label: `Removing ${oldItem.name}`, rawArgs: { dish_id: oldItem.dishId }, traces, emit });
    const addRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "add_to_cart", label: `Adding ${replacement.name}`, rawArgs: { dish_id: replacement.id, quantity: oldItem.quantity }, traces, emit });
    if (addRes.isError) return { reply: `Couldn't swap dish: ${String(addRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    cart = addRes.data.cart as CartView;
    nextLastDishId = replacement.id;
    cartModified = true;
    emit({ type: "cart_update", cart });
    const prevRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "preview_order", label: "Refreshing order preview", rawArgs: {}, traces, emit });
    if (!prevRes.isError) {
      preview = prevRes.data.preview as OrderPreviewResult;
      emit({ type: "preview", preview });
      return { reply: `Swapped **${oldItem.name}** for **${replacement.name}**.\n\n${formatPreviewReply(preview)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    return { reply: `Swapped to **${replacement.name}**, but preview failed: ${String(prevRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
  }

  // 4. Ambiguous prompts -> ONE clarifying question
  if (/^(order food|food|hungry|bhook lagi|suggest|order from the best restaurant|something good|something nice|kuch mangwa do|anything)[.!?]*$/i.test(lower)) {
    const mealHint = getTimeOfDayGreeting();
    const usual = prefs.favoriteDishes[0];
    const reply = usual
      ? `What are you in the mood for this ${mealHint} — maybe your usual **${usual.name}** from **${usual.restaurantName}**, or something else?`
      : `What cuisine or spice level would you like for ${mealHint} (and any budget limit beyond your ₹${user.defaultBudgetInr} default)?`;
    return { reply, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
  }

  // 5. General search / recommendation / preview flow
  const hasExplicitBudget = /(?:under|below|within|budget|max|less than|ke neeche|ke andar)\s*[₹rs.]*\s*(\d{2,5})/i.test(message) || /₹\s*(\d{2,5})/.test(message);
  const requestedQty = parseQuantity(message);
  const budgetInr = parseBudgetInr(message);
  const effectiveMaxPrice = requestedQty > 1 ? undefined : (budgetInr ?? user.defaultBudgetInr);
  const itemBudgetCap = hasExplicitBudget && budgetInr && requestedQty === 1
    ? Math.max(50, budgetInr >= 524 ? Math.floor(budgetInr / 1.05) : Math.floor((budgetInr - 35) / 1.05))
    : effectiveMaxPrice;
  const maxEta = parseEtaMinutes(message);
  const spiceLevel = parseSpiceLevel(message);
  const cuisine = extractCuisine(message);
  const wantJain = /\bjain\b/i.test(message);
  const explicitOrderFrom = message.match(/order from\s+([^,.;!?]+)/i)?.[1]?.trim();

  const requestedAllergenDish = user.allergens.find((al) => {
    if (al === "shellfish" && /\b(prawn|prawns|shrimp|crab|lobster|shellfish)\b/i.test(lower) && !/\b(no|without)\s+(prawn|prawns|shrimp|crab|lobster|shellfish)|shellfish[- ]?free/i.test(lower)) return true;
    if (al === "eggs" && /\b(egg|eggs|omelette|anda)\b/i.test(lower) && !/\b(no|without)\s+(egg|eggs|anda)|egg[- ]?free/i.test(lower)) return true;
    if (al === "peanuts" && /\b(peanut|peanuts|groundnut)\b/i.test(lower) && !/\b(no|without)\s+(peanut|peanuts|groundnut)|peanut[- ]?free/i.test(lower)) return true;
    if (al === "dairy" && /\b(paneer|cheese|butter|ghee|milk|cream)\b/i.test(lower) && !/\b(no|without)\s+(dairy|milk|cheese|butter|ghee|cream)|dairy[- ]?free/i.test(lower)) return true;
    return false;
  });

  if (explicitOrderFrom) {
    const restSearch = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "search_restaurants", label: `Looking up ${explicitOrderFrom}`, rawArgs: { city: user.city, query: explicitOrderFrom, open_only: true, limit: 5 }, traces, emit });
    browsed = true;
    const found = (restSearch.data.restaurants ?? []) as RestaurantSummary[];
    if (!found.some((r) => r.name.toLowerCase().includes(explicitOrderFrom.toLowerCase()))) {
      return {
        reply: `I couldn't find an open restaurant named **${explicitOrderFrom}** in **${user.city}**. Would you like to see safe **${user.diet}** options nearby instead?`,
        cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed,
      };
    }
  }

  const stopWords = new Set([
    "order", "add", "find", "show", "get", "give", "me", "something", "please", "under", "below", "within",
    "arrives", "arrive", "in", "minutes", "min", "no", "peanuts", "peanut", "dairy", "milk", "gluten", "eggs", "egg",
    "soy", "shellfish", "tree", "nut", "nuts", "free", "without", "allergic", "im", "i", "am", "vegetarian", "veg",
    "jain", "eggetarian", "nonveg", "non", "spicy", "mild", "less", "light", "extra", "for", "to", "my", "cart",
    "from", "food", "meal", "lunch", "dinner", "breakfast", "that", "and", "or", "with", "strictly", "including",
    "taxes", "tax", "delivery", "fee", "fees", "keep", "total", "budget", "limit", "an", "a", "the", "of", "at",
    "on", "is", "it", "bhai", "ek", "dikhao", "mangwa", "chahiye", "kar", "do", "rs", "two", "office", "whatever",
    "they", "recommend", "chennai", "bengaluru", "bangalore", "delhi", "pune", "hyderabad", "mumbai", "south",
    "north", "indian", "want", "need", "good", "fast", "quick", "cheap", "cheaper", "nice", "chinese", "dessert",
  ]);
  const cleanedQuery = (explicitOrderFrom ?? message)
    .replace(/₹\s*\d+|rs\.?\s*\d+|\b\d+\b/gi, " ")
    .replace(/[^a-zA-Z\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !stopWords.has(w.toLowerCase()))
    .map((w) => w.replace(/biryanis$/i, "biryani"))
    .join(" ")
    .trim();

  const searchArgs: Record<string, unknown> = { city: user.city, open_only: true, limit: 10 };
  if (itemBudgetCap !== undefined) searchArgs.max_price = itemBudgetCap;
  if (cuisine && !explicitOrderFrom) searchArgs.cuisine = cuisine;
  if (wantJain) searchArgs.diet = "jain";
  if (spiceLevel && requestedQty === 1) searchArgs.spice_level = spiceLevel;
  if (maxEta) searchArgs.max_eta_minutes = maxEta;
  if (cleanedQuery && cleanedQuery.length >= 3 && cleanedQuery.length <= 36) searchArgs.query = cleanedQuery;

  let searchRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "search_restaurants", label: "Searching safe restaurants", rawArgs: searchArgs, traces, emit });
  browsed = true;
  let restaurants = (searchRes.data.restaurants ?? []) as RestaurantSummary[];

  if (restaurants.length === 0 && (searchArgs.query || searchArgs.spice_level || searchArgs.cuisine)) {
    const fallbackArgs: Record<string, unknown> = { city: user.city, open_only: true, limit: 10 };
    if (itemBudgetCap !== undefined) fallbackArgs.max_price = itemBudgetCap;
    if (wantJain) fallbackArgs.diet = "jain";
    if (maxEta) fallbackArgs.max_eta_minutes = maxEta;
    searchRes = await dispatchMcpTool({ mcpClient, caller: "llm", toolName: "search_restaurants", label: "Broadening search while keeping safety limits", rawArgs: fallbackArgs, traces, emit });
    restaurants = (searchRes.data.restaurants ?? []) as RestaurantSummary[];
  }

  if (requestedAllergenDish) {
    const altText = restaurants[0]?.matchingDishes[0]
      ? ` As a safe alternative, **${restaurants[0].name}** offers **${restaurants[0].matchingDishes[0].name}** (₹${restaurants[0].matchingDishes[0].priceInr}), free of **${requestedAllergenDish}**.`
      : "";
    return {
      reply: `I **cannot add** dishes containing **${requestedAllergenDish}** because your profile strictly blocks **${requestedAllergenDish}**.${altText}`,
      cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed,
    };
  }

  if (restaurants.length === 0) {
    return {
      reply: `I couldn't find an open restaurant in **${user.city}** matching your constraints (diet: **${user.diet}**, blocked allergens: **${user.allergens.length ? user.allergens.join(", ") : "none"}**${itemBudgetCap ? `, budget: **≤₹${budgetInr ?? itemBudgetCap}**` : ""}${maxEta ? `, ETA: **≤${maxEta} min**` : ""}).`,
      cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed,
    };
  }

  const qTokens = cleanedQuery ? cleanedQuery.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const matchedRest = qTokens.length > 0
    ? restaurants.find((r) => r.matchingDishes.some((d) => qTokens.every((tok) => d.name.toLowerCase().includes(tok))))
      ?? restaurants.find((r) => r.matchingDishes.some((d) => qTokens.some((tok) => d.name.toLowerCase().includes(tok))))
    : undefined;
  const topRest = matchedRest ?? restaurants[0]!;
  nextLastRestId = topRest.id;

  const menuRes = await dispatchMcpTool({
    mcpClient,
    caller: "llm",
    toolName: "get_menu",
    label: `Checking menu at ${topRest.name}`,
    rawArgs: {
      restaurant_id: topRest.id,
      safe_only: true,
      ...(itemBudgetCap !== undefined ? { max_price: itemBudgetCap } : {}),
      ...(spiceLevel && requestedQty === 1 ? { spice_level: spiceLevel } : {}),
    },
    traces,
    emit,
  });

  const safeMenu = ((menuRes.data.dishes ?? []) as Array<{ id: string; name: string; priceInr: number; spiceLevel: SpiceLevel; compatibility: { allowedForUser: boolean } }>).filter((d) => d.compatibility.allowedForUser);
  const dishMatch = qTokens.length > 0
    ? safeMenu.find((d) => qTokens.every((tok) => d.name.toLowerCase().includes(tok)))
      ?? safeMenu.find((d) => qTokens.some((tok) => d.name.toLowerCase().includes(tok)))
    : undefined;
  const chosen = dishMatch ?? safeMenu[0];
  if (chosen) nextLastDishId = chosen.id;

  const wantsAdd = requestedQty > 1 || /\b(order|add|get me|get\b|mangwa|chahiye|buy|cart|for two)\b/i.test(lower);
  if (wantsAdd && chosen) {
    const addRes = await dispatchMcpTool({
      mcpClient,
      caller: "llm",
      toolName: "add_to_cart",
      label: `Adding ${requestedQty}× ${chosen.name}`,
      rawArgs: { dish_id: chosen.id, quantity: requestedQty, replace_cart: true },
      traces,
      emit,
    });
    if (addRes.isError) {
      return { reply: `Blocked adding **${chosen.name}**: **${String(addRes.data.code)}** — ${String(addRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    cart = addRes.data.cart as CartView;
    cartModified = true;
    emit({ type: "cart_update", cart });

    const prevRes = await dispatchMcpTool({
      mcpClient,
      caller: "llm",
      toolName: "preview_order",
      label: "Generating order preview",
      rawArgs: hasExplicitBudget && budgetInr && requestedQty === 1 ? { budget_limit_inr: budgetInr } : {},
      traces,
      emit,
    });
    if (prevRes.isError) {
      return { reply: `Added **${requestedQty}× ${chosen.name}**, but preview was blocked: **${String(prevRes.data.code)}** — ${String(prevRes.data.message)}`, cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed };
    }
    preview = prevRes.data.preview as OrderPreviewResult;
    emit({ type: "preview", preview });
    return {
      reply: `I found **${requestedQty}× ${chosen.name}** at **${topRest.name}** (${topRest.rating}★, ETA ${preview.eta.totalMinutes} min) — verified safe for your **${user.diet}** profile${user.allergens.length ? ` with no **${user.allergens.join(", ")}**` : ""}.\n\n${formatPreviewReply(preview)}`,
      cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed,
    };
  }

  const lines = restaurants.slice(0, 3).map((r) => {
    const d = r.matchingDishes[0];
    return `• **${r.name}** (${r.rating}★ • ETA ${r.eta.totalMinutes} min • ${r.cuisine})${d ? ` — try **${d.name}** (₹${d.priceInr})` : ""}`;
  });
  return {
    reply: `Here are safe **${user.diet}** options in **${user.city}**${user.allergens.length ? ` avoiding **${user.allergens.join(", ")}**` : ""}:\n${lines.join("\n")}\n\nSay **"order from ${topRest.name}"** to add one to your cart and preview it!`,
    cart, preview, nextLastRestId, nextLastDishId, cartModified, browsed,
  };
}
