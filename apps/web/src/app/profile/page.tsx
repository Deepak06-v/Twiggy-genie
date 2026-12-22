"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, Sparkles, Trash2, CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth, type UserProfile } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGEN_OPTIONS = ["peanuts", "tree_nuts", "dairy", "gluten", "eggs", "soy", "shellfish"];

interface Preferences {
  favoriteRestaurants: Array<{ restaurantId: string; name: string; orderCount: number }>;
  favoriteDishes: Array<{ dishId: string; name: string; restaurantName: string; count: number }>;
  preferredCuisines: Array<{ cuisine: string; count: number }>;
  preferredSpiceLevel: string | null;
  totalOrders: number;
}

export default function ProfilePage() {
  const { user, token, loading: authLoading, setAuth } = useAuth();
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.defaultBudgetInr);
    void apiFetch<{ preferences: Preferences }>("/api/preferences").then((r) => setPrefs(r.preferences)).catch(() => {});
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const res = await apiFetch<{ user: UserProfile }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ name, city, address, diet, allergens, defaultBudgetInr: Number(budget) }),
    });
    if (token) setAuth(token, res.user);
    setSaved(true);
  };

  const handleClearPrefs = async () => {
    await apiFetch("/api/preferences", { method: "DELETE" });
    setPrefs({ favoriteRestaurants: [], favoriteDishes: [], preferredCuisines: [], preferredSpiceLevel: null, totalOrders: 0 });
  };

  if (authLoading) return <AppShell><div className="p-12 text-center text-sm text-[#71717a]">Loading...</div></AppShell>;
  if (!user) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
          <h1 className="text-xl font-bold">Sign in to manage your profile</h1>
          <Link href="/auth" className="inline-flex px-5 py-2.5 rounded-xl bg-[#e85d04] text-white font-semibold text-sm">
            Sign in
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-6 space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-[#18181b]">Profile & Safety</h1>
          <p className="text-sm text-[#71717a]">Changes automatically invalidate open order previews for your protection.</p>
        </div>

        <form onSubmit={handleSave} className="rounded-2xl bg-white border border-[#e4e2dd] p-6 space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold text-[#3f3f46] mb-1">Full name</label>
              <input id="prof-name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-[#d4d0c8] px-3.5 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="prof-email" className="block text-xs font-semibold text-[#3f3f46] mb-1">Email</label>
              <input id="prof-email" value={user.email} disabled className="w-full rounded-xl border border-[#e4e2dd] bg-[#f4f1ec] px-3.5 py-2 text-sm text-[#71717a]" />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="prof-city" className="block text-xs font-semibold text-[#3f3f46] mb-1">City</label>
              <select id="prof-city" value={city} onChange={(e) => setCity(e.target.value)} className="w-full rounded-xl border border-[#d4d0c8] px-3 py-2 text-sm bg-white">
                {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="prof-address" className="block text-xs font-semibold text-[#3f3f46] mb-1">Delivery address</label>
              <input id="prof-address" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-xl border border-[#d4d0c8] px-3.5 py-2 text-sm" />
            </div>
          </div>

          <div className="max-w-[200px]">
            <label htmlFor="prof-budget" className="block text-xs font-semibold text-[#3f3f46] mb-1">Default budget (₹)</label>
            <input id="prof-budget" type="number" min={50} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="w-full rounded-xl border border-[#d4d0c8] px-3.5 py-2 text-sm" />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#3f3f46] mb-1.5">Dietary restriction (enforced in backend)</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(["veg", "jain", "eggetarian", "nonveg"] as const).map((d) => (
                <button
                  type="button"
                  key={d}
                  onClick={() => setDiet(d)}
                  className={`py-2 rounded-xl text-xs font-bold uppercase border transition-colors ${diet === d ? "bg-[#f0fdf4] border-[#15803d] text-[#15803d]" : "border-[#d4d0c8] text-[#52525b]"}`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#3f3f46] mb-1.5 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#15803d]" /> Blocked allergens (fail-closed)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGEN_OPTIONS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    onClick={() => setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))}
                    className={`px-3 py-1 rounded-full text-xs font-medium border ${active ? "bg-[#fef2f2] border-[#dc2626] text-[#b91c1c]" : "border-[#d4d0c8] text-[#52525b]"}`}
                  >
                    {active ? `✕ ${a.replace("_", " ")}` : a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] text-white font-semibold text-sm">
              Save Preferences
            </button>
            {saved && (
              <span className="text-xs font-semibold text-[#15803d] flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> Saved! Open order confirmations invalidated.
              </span>
            )}
          </div>
        </form>

        <div className="rounded-2xl bg-white border border-[#e4e2dd] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-[#18181b] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#e85d04]" /> Preference Memory
            </h2>
            {prefs && prefs.totalOrders > 0 && (
              <button onClick={handleClearPrefs} className="text-xs text-[#71717a] hover:text-[#b91c1c] flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> Reset
              </button>
            )}
          </div>
          {!prefs || prefs.totalOrders === 0 ? (
            <p className="text-sm text-[#71717a]">Place orders to let Genie remember your favorite dishes and restaurants.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs font-semibold text-[#71717a] uppercase mb-1.5">Favorite Restaurants</div>
                <ul className="space-y-1">
                  {prefs.favoriteRestaurants.map((r) => (
                    <li key={r.restaurantId}>{r.name} <span className="text-xs text-[#71717a]">({r.orderCount}×)</span></li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="text-xs font-semibold text-[#71717a] uppercase mb-1.5">Usual Dishes</div>
                <ul className="space-y-1">
                  {prefs.favoriteDishes.slice(0, 5).map((d) => (
                    <li key={d.dishId}>{d.name} <span className="text-xs text-[#71717a]">({d.count}×)</span></li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
