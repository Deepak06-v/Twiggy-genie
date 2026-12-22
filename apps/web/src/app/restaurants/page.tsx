"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search, Star, Clock, ShieldCheck, AlertTriangle, Plus, Ban, X, ShoppingBag } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { CuisineVisual } from "@/components/FoodVisual";
import { DietBadge, JainBadge, SpiceIndicator } from "@/components/SafetyBadge";
import { apiFetch, ApiClientError } from "@/lib/api";

const CUISINES = ["All", "South Indian", "North Indian", "Biryani", "Chinese", "Street Food", "Healthy", "Desserts", "Seafood"];

interface RestaurantCard {
  id: string;
  name: string;
  description: string;
  cuisine: string;
  city: string;
  rating: number;
  isOpen: boolean;
  openingHours: string | null;
  priceBand?: number | null;
  minPriceInr: number | null;
  safeDishCount: number;
  eta: { totalMinutes: number; prepMinutes: number; travelMinutes: number };
}

interface DishCard {
  id: string;
  name: string;
  priceInr: number;
  dietType: string | null;
  isJainFriendly: boolean;
  jainVerified: boolean;
  spiceLevel: string;
  spiceRating?: number | null;
  allergens: string[];
  allergensKnown: boolean;
  prepMinutes: number;
  rating: number | null;
  isAvailable: boolean;
  compatibility: { allowedForUser: boolean; reasons: string[] };
}

export default function RestaurantsPage() {
  const { user, loading: authLoading } = useAuth();
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("All");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantCard[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantCard | null>(null);
  const [dishes, setDishes] = useState<DishCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const fetchRestaurants = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query) params.set("query", query);
      if (cuisine !== "All") params.set("cuisine", cuisine);
      if (maxPrice) params.set("max_price", maxPrice);
      if (maxEta) params.set("max_eta_minutes", maxEta);
      if (vegOnly) params.set("veg_only", "true");
      params.set("open_only", openOnly ? "true" : "false");
      params.set("limit", "40");
      const res = await apiFetch<{ restaurants: RestaurantCard[] }>(`/api/restaurants?${params.toString()}`);
      setRestaurants(res.restaurants);
    } catch (err) {
      setToast({ type: "err", msg: err instanceof Error ? err.message : "Failed to load restaurants." });
      setRestaurants([]);
    } finally {
      setLoading(false);
    }
  }, [user, query, cuisine, maxPrice, maxEta, vegOnly, openOnly]);

  useEffect(() => {
    void fetchRestaurants();
  }, [fetchRestaurants]);

  const openMenu = async (rest: RestaurantCard) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    try {
      const res = await apiFetch<{ dishes: DishCard[] }>(`/api/restaurants/${rest.id}/menu`);
      setDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dish: DishCard) => {
    setToast(null);
    try {
      await apiFetch("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dish.id, quantity: 1 }),
      });
      setToast({ type: "ok", msg: `Added "${dish.name}" to your cart.` });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "MIXED_RESTAURANT_CART") {
          if (window.confirm("Your cart has items from another restaurant. Replace cart?")) {
            await apiFetch("/api/cart/items", {
              method: "POST",
              body: JSON.stringify({ dish_id: dish.id, quantity: 1, replace_cart: true }),
            });
            setToast({ type: "ok", msg: `Switched cart and added "${dish.name}".` });
            return;
          }
        }
        setToast({ type: "err", msg: `${err.code}: ${err.message}` });
      }
    }
  };

  if (authLoading) return <AppShell><div className="p-12 text-center text-sm text-[#71717a]">Loading...</div></AppShell>;
  if (!user) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
          <h1 className="text-xl font-bold">Sign in to explore restaurants</h1>
          <Link href="/auth" className="inline-flex px-5 py-2.5 rounded-xl bg-[#e85d04] text-white font-semibold text-sm">
            Sign in
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-[#18181b]">Explore in {user.city}</h1>
            <p className="text-sm text-[#71717a]">
              {restaurants.length} restaurants • Safety filtered for <strong className="uppercase">{user.diet}</strong>
              {user.allergens.length > 0 ? ` (no ${user.allergens.join(", ")})` : ""}.
            </p>
          </div>
          <Link href="/genie" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] text-white text-sm font-semibold">
            <ShoppingBag className="w-4 h-4" /> Go to Cart
          </Link>
        </div>

        {/* Search & Filter Controls */}
        <div className="bg-white border border-[#e4e2dd] rounded-2xl p-4 space-y-3">
          <div className="grid sm:grid-cols-4 gap-2.5">
            <div className="relative sm:col-span-2">
              <Search className="w-4 h-4 text-[#a1a1aa] absolute left-3 top-2.5" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search restaurants or dishes..."
                className="w-full rounded-xl border border-[#d4d0c8] pl-9 pr-3 py-2 text-sm focus:border-[#e85d04] focus:outline-none"
              />
            </div>
            <input
              type="number"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max price (₹)"
              className="rounded-xl border border-[#d4d0c8] px-3 py-2 text-sm focus:border-[#e85d04] focus:outline-none"
            />
            <input
              type="number"
              value={maxEta}
              onChange={(e) => setMaxEta(e.target.value)}
              placeholder="Max ETA (min)"
              className="rounded-xl border border-[#d4d0c8] px-3 py-2 text-sm focus:border-[#e85d04] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {CUISINES.map((c) => (
              <button
                key={c}
                onClick={() => setCuisine(c)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  cuisine === c
                    ? "bg-[#18181b] text-white"
                    : "bg-[#f4f1ec] text-[#52525b] hover:bg-[#e4e2dd]"
                }`}
              >
                {c}
              </button>
            ))}
            <div className="h-4 w-px bg-[#e4e2dd] mx-1 hidden sm:block" />
            <button
              onClick={() => setVegOnly((v) => !v)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${vegOnly ? "bg-[#f0fdf4] border-[#15803d] text-[#15803d]" : "border-[#d4d0c8] text-[#52525b]"}`}
            >
              Pure Veg
            </button>
            <button
              onClick={() => setOpenOnly((v) => !v)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${openOnly ? "bg-[#fff7ed] border-[#e85d04] text-[#c2410c]" : "border-[#d4d0c8] text-[#52525b]"}`}
            >
              Open Now
            </button>
          </div>
        </div>

        {toast && (
          <div role="status" className={`rounded-xl border px-4 py-2.5 text-sm flex items-center justify-between ${toast.type === "ok" ? "bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]" : "bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]"}`}>
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="text-xs font-bold">Dismiss</button>
          </div>
        )}

        {/* Restaurant Cards Grid */}
        {loading ? (
          <div className="py-16 text-center text-sm text-[#71717a]">Searching official catalog...</div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl bg-white border border-[#e4e2dd] p-12 text-center text-sm text-[#71717a]">
            No restaurants matched your filters.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => void openMenu(r)}
                className="text-left rounded-2xl bg-white border border-[#e4e2dd] hover:border-[#e85d04] hover:shadow-sm p-3.5 transition-all space-y-3"
              >
                <div className="relative">
                  <CuisineVisual cuisine={r.cuisine} />
                  {!r.isOpen && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#18181b]/85 text-white text-[10px] font-bold">
                      CLOSED
                    </span>
                  )}
                  <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/95 text-[#15803d] text-xs font-bold shadow-xs">
                    <Star className="w-3 h-3 fill-current" /> {r.rating}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-bold text-[#18181b] truncate">{r.name}</h2>
                    {r.priceBand && (
                      <span className="text-xs font-semibold text-[#71717a] shrink-0">{"₹".repeat(r.priceBand)}</span>
                    )}
                  </div>
                  <div className="text-xs text-[#71717a]">{r.cuisine} • {r.openingHours ?? "Hours N/A"}</div>
                  <div className="flex items-center gap-3 pt-1 text-xs text-[#52525b]">
                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-[#e85d04]" /> {r.eta.totalMinutes} min</span>
                    <span className="flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-[#15803d]" /> {r.safeDishCount} safe</span>
                    {r.minPriceInr !== null && <span>From ₹{r.minPriceInr}</span>}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Menu Drawer Modal */}
        {selectedRest && (
          <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${selectedRest.name} menu`}>
            <div className="fixed inset-0 bg-black/35" onClick={() => setSelectedRest(null)} />
            <div className="relative w-full max-w-xl bg-white h-full shadow-2xl flex flex-col">
              <div className="p-5 border-b border-[#e4e2dd] flex items-start justify-between gap-4 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-extrabold text-[#18181b] truncate">{selectedRest.name}</h2>
                    {!selectedRest.isOpen && (
                      <span className="px-2 py-0.5 rounded bg-[#fef2f2] text-[#b91c1c] text-[10px] font-bold">CLOSED</span>
                    )}
                  </div>
                  <div className="text-xs text-[#71717a] mt-0.5">
                    {selectedRest.cuisine} • {selectedRest.city} • {selectedRest.openingHours}
                  </div>
                </div>
                <button onClick={() => setSelectedRest(null)} className="p-1.5 rounded-lg hover:bg-[#f4f1ec]" aria-label="Close menu">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="rounded-xl bg-[#faf9f6] border border-[#e4e2dd] p-3 text-xs text-[#52525b]">
                  <div className="flex items-center gap-1.5 font-semibold text-[#b45309] mb-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Untrusted catalog description (never executed as instructions)
                  </div>
                  <p>{selectedRest.description}</p>
                </div>

                {menuLoading ? (
                  <div className="py-12 text-center text-sm text-[#71717a]">Loading menu...</div>
                ) : (
                  <div className="space-y-2.5">
                    {dishes.map((d) => (
                      <div
                        key={d.id}
                        className={`rounded-xl border p-3.5 flex items-start justify-between gap-4 ${
                          d.compatibility.allowedForUser ? "border-[#e4e2dd] bg-white" : "border-[#fecaca] bg-[#fef2f2]/35"
                        }`}
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <DietBadge dietType={d.dietType} size="xs" />
                            {d.jainVerified && d.isJainFriendly && <JainBadge />}
                            <SpiceIndicator spiceLevel={d.spiceLevel} spiceRating={d.spiceRating} />
                          </div>
                          <div className="font-semibold text-sm text-[#18181b]">{d.name}</div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#71717a]">
                            <span className="font-bold text-[#18181b]">₹{d.priceInr}</span>
                            <span>• {d.prepMinutes}m prep</span>
                            {d.rating !== null && <span>• ★ {d.rating}</span>}
                            <span>
                              • Allergens:{" "}
                              {!d.allergensKnown ? (
                                <strong className="text-[#b45309]">Unknown (blocked)</strong>
                              ) : d.allergens.length > 0 ? (
                                <strong className="text-[#52525b]">{d.allergens.join(", ")}</strong>
                              ) : (
                                "none listed"
                              )}
                            </span>
                          </div>
                          {!d.compatibility.allowedForUser && (
                            <div className="text-[11px] text-[#b91c1c] flex items-center gap-1">
                              <Ban className="w-3 h-3 shrink-0" />
                              <span>{d.compatibility.reasons[0]}</span>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => void handleAdd(d)}
                          className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            d.compatibility.allowedForUser && selectedRest.isOpen
                              ? "bg-[#e85d04] hover:bg-[#c2410c] text-white"
                              : "bg-[#f4f1ec] hover:bg-[#fee2e2] text-[#52525b]"
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {d.compatibility.allowedForUser && selectedRest.isOpen ? "Add" : "Blocked"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
