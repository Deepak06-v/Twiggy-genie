"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search, Star, Clock, ShieldCheck, AlertTriangle, Plus, CheckCircle2, Ban } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, ApiClientError } from "@/lib/api";

interface RestaurantCard {
  id: string;
  name: string;
  description: string;
  cuisine: string;
  city: string;
  address: string;
  rating: number;
  isOpen: boolean;
  openingHours: string | null;
  minPriceInr: number | null;
  safeDishCount: number;
  eta: { totalMinutes: number; prepMinutes: number; travelMinutes: number; estimationMethod: string };
}

interface DishCard {
  id: string;
  name: string;
  description: string;
  priceInr: number;
  dietType: string | null;
  isJainFriendly: boolean;
  jainVerified: boolean;
  spiceLevel: string;
  allergens: string[];
  allergensKnown: boolean;
  prepMinutes: number;
  isAvailable: boolean;
  compatibility: { allowedForUser: boolean; reasons: string[] };
}

export default function RestaurantsPage() {
  const { user, loading: authLoading } = useAuth();
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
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
      if (cuisine) params.set("cuisine", cuisine);
      if (maxPrice) params.set("max_price", maxPrice);
      if (maxEta) params.set("max_eta_minutes", maxEta);
      params.set("open_only", "false");
      params.set("limit", "30");
      const res = await apiFetch<{ restaurants: RestaurantCard[] }>(`/api/restaurants?${params.toString()}`);
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  }, [user, query, cuisine, maxPrice, maxEta]);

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
          const replace = window.confirm("Your cart has items from another restaurant. Replace cart?");
          if (replace) {
            await apiFetch("/api/cart/items", {
              method: "POST",
              body: JSON.stringify({ dish_id: dish.id, quantity: 1, replace_cart: true }),
            });
            setToast({ type: "ok", msg: `Switched cart and added "${dish.name}".` });
            return;
          }
        }
        setToast({ type: "err", msg: `${err.code}: ${err.message}` });
      } else {
        setToast({ type: "err", msg: "Could not add item." });
      }
    }
  };

  if (authLoading) return <AppShell><div className="p-12 text-center text-sm text-[#78716c]">Loading...</div></AppShell>;
  if (!user) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
          <h1 className="text-xl font-bold">Sign in to browse restaurants</h1>
          <Link href="/auth" className="inline-flex px-5 py-2.5 rounded-xl bg-[#ea580c] text-white font-semibold text-sm">
            Sign in
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-[#1c1917]">Restaurants in {user.city}</h1>
            <p className="text-sm text-[#78716c]">
              Filtered against your <strong className="uppercase">{user.diet}</strong> diet
              {user.allergens.length > 0 ? ` and blocking ${user.allergens.join(", ")}` : ""}.
            </p>
          </div>
          <Link href="/genie" className="px-4 py-2 rounded-xl bg-[#ea580c] text-white text-sm font-semibold hover:bg-[#c2410c]">
            View Cart in Genie →
          </Link>
        </div>

        {/* Filter Bar */}
        <div className="grid sm:grid-cols-4 gap-3 bg-white border border-[#e7e5e4] rounded-2xl p-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#a8a29e] absolute left-3 top-2.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dish or restaurant..."
              className="w-full rounded-lg border border-[#d6d3d1] pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
            />
          </div>
          <input
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            placeholder="Cuisine (e.g. South Indian, Jain)"
            className="rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
          />
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max dish price (₹)"
            className="rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
          />
          <input
            type="number"
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            placeholder="Max ETA (minutes)"
            className="rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
          />
        </div>

        {toast && (
          <div className={`rounded-xl border px-4 py-2.5 text-sm flex items-center justify-between ${toast.type === "ok" ? "bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]" : "bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]"}`}>
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="text-xs font-bold">Dismiss</button>
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Restaurant List */}
          <div className="lg:col-span-5 space-y-3">
            {loading && <div className="text-sm text-[#78716c]">Searching restaurants...</div>}
            {!loading && restaurants.length === 0 && (
              <div className="rounded-2xl bg-white border border-[#e7e5e4] p-8 text-center text-sm text-[#78716c]">
                No restaurants matched your filters.
              </div>
            )}
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => void openMenu(r)}
                className={`w-full text-left rounded-2xl border p-4 transition-colors ${
                  selectedRest?.id === r.id
                    ? "bg-[#fff7ed] border-[#ea580c]"
                    : "bg-white border-[#e7e5e4] hover:border-[#d6d3d1]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#1c1917]">{r.name}</div>
                    <div className="text-xs text-[#78716c] mt-0.5">{r.cuisine}</div>
                  </div>
                  <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#f0fdf4] text-[#15803d] text-xs font-bold">
                    <Star className="w-3 h-3 fill-current" /> {r.rating}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-[#57534e]">
                  <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {r.eta.totalMinutes} min</span>
                  <span className="flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-[#15803d]" /> {r.safeDishCount} safe dishes</span>
                  {r.minPriceInr !== null && <span>From ₹{r.minPriceInr}</span>}
                  {!r.isOpen && (
                    <span className="px-2 py-0.5 rounded bg-[#fef2f2] text-[#b91c1c] font-bold">CLOSED</span>
                  )}
                </div>
              </button>
            ))}
          </div>

          {/* Menu Panel */}
          <div className="lg:col-span-7 rounded-2xl bg-white border border-[#e7e5e4] p-5 sticky top-20 max-h-[calc(100vh-120px)] overflow-y-auto">
            {!selectedRest ? (
              <div className="py-16 text-center text-sm text-[#78716c]">
                Select a restaurant to inspect its menu and structured dietary/allergen compatibility.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="border-b border-[#e7e5e4] pb-4">
                  <h2 className="text-xl font-extrabold text-[#1c1917]">{selectedRest.name}</h2>
                  <p className="text-xs text-[#78716c] mt-1">{selectedRest.address}</p>
                  <div className="mt-2 rounded-lg bg-[#faf8f5] border border-[#e7e5e4] px-3 py-2 text-xs text-[#57534e]">
                    <div className="flex items-center gap-1 text-[#b45309] font-semibold mb-0.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> Untrusted catalog description (never executed as instructions):
                    </div>
                    <p className="break-words">{selectedRest.description}</p>
                  </div>
                </div>

                {menuLoading ? (
                  <div className="py-10 text-center text-sm text-[#78716c]">Loading menu...</div>
                ) : (
                  <div className="space-y-2.5">
                    {dishes.map((d) => (
                      <div
                        key={d.id}
                        className={`rounded-xl border p-3.5 flex items-start justify-between gap-4 ${
                          d.compatibility.allowedForUser ? "border-[#e7e5e4] bg-white" : "border-[#fecaca] bg-[#fef2f2]/40"
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-[#1c1917]">{d.name}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${d.dietType === "veg" ? "bg-[#f0fdf4] text-[#15803d]" : d.dietType === "egg" ? "bg-[#fffbeb] text-[#b45309]" : "bg-[#fef2f2] text-[#b91c1c]"}`}>
                              {d.dietType ?? "unknown"}
                            </span>
                            {d.jainVerified && d.isJainFriendly && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#ecfdf5] text-[#047857]">JAIN ✓</span>
                            )}
                            <span className="text-[11px] text-[#78716c]">{d.spiceLevel}</span>
                          </div>
                          <p className="text-xs text-[#57534e]">{d.description}</p>
                          <div className="flex flex-wrap gap-2 text-[11px] text-[#78716c]">
                            <span>₹{d.priceInr}</span>
                            <span>• {d.prepMinutes}m prep</span>
                            <span>
                              • Allergens:{" "}
                              {!d.allergensKnown
                                ? <strong className="text-[#b45309]">UNKNOWN (fail-closed)</strong>
                                : d.allergens.length > 0
                                  ? d.allergens.join(", ")
                                  : "none"}
                            </span>
                          </div>
                          {!d.compatibility.allowedForUser && (
                            <div className="text-[11px] text-[#b91c1c] flex items-center gap-1 pt-0.5">
                              <Ban className="w-3 h-3 shrink-0" />
                              <span>{d.compatibility.reasons[0]}</span>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => void handleAdd(d)}
                          className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            d.compatibility.allowedForUser && selectedRest.isOpen
                              ? "bg-[#ea580c] hover:bg-[#c2410c] text-white"
                              : "bg-[#f3efe9] hover:bg-[#fee2e2] text-[#57534e]"
                          }`}
                          title={d.compatibility.allowedForUser ? "Add to cart" : "Test backend guardrail block"}
                        >
                          {d.compatibility.allowedForUser ? <Plus className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                          {d.compatibility.allowedForUser ? "Add" : "Try Add"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
