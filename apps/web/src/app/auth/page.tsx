"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Sparkles, Loader2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth, type UserProfile } from "@/components/AuthProvider";
import { apiFetch, ApiClientError } from "@/lib/api";

const CITIES = ["Bengaluru", "Mysuru", "Hubballi", "Hyderabad", "Chennai", "Mumbai"];
const ALLERGEN_OPTIONS = ["peanuts", "tree_nuts", "dairy", "gluten", "eggs", "soy", "shellfish", "fish", "sesame"];

export default function AuthPage() {
  const router = useRouter();
  const { setAuth } = useAuth();
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("Indiranagar 100 Feet Road");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanuts"]);
  const [defaultBudgetInr, setDefaultBudgetInr] = useState(500);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await apiFetch<{ token: string; user: UserProfile }>("/api/auth/login", {
          method: "POST",
          token: null,
          body: JSON.stringify({ email, password }),
        });
        setAuth(res.token, res.user);
      } else {
        const res = await apiFetch<{ token: string; user: UserProfile }>("/api/auth/signup", {
          method: "POST",
          token: null,
          body: JSON.stringify({
            name,
            email,
            password,
            city,
            address,
            diet,
            allergens,
            defaultBudgetInr: Number(defaultBudgetInr) || 500,
          }),
        });
        setAuth(res.token, res.user);
      }
      router.push("/genie");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded-2xl bg-white border border-[#e7e5e4] shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-2 mb-6">
            <div className="w-9 h-9 rounded-xl bg-[#fff7ed] text-[#ea580c] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-[#1c1917]">
                {mode === "signup" ? "Create your Twiggy Genie profile" : "Welcome back"}
              </h1>
              <p className="text-xs text-[#78716c]">
                Your dietary & allergen preferences are enforced server-side on every tool call.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#f3efe9] mb-6">
            <button
              type="button"
              onClick={() => { setMode("signup"); setError(null); }}
              className={`py-2 rounded-lg text-sm font-semibold transition-colors ${mode === "signup" ? "bg-white text-[#1c1917] shadow-xs" : "text-[#57534e]"}`}
            >
              Sign up
            </button>
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); }}
              className={`py-2 rounded-lg text-sm font-semibold transition-colors ${mode === "login" ? "bg-white text-[#1c1917] shadow-xs" : "text-[#57534e]"}`}
            >
              Log in
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-2.5 text-sm text-[#b91c1c]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-semibold text-[#44403c] mb-1">Full name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="w-full rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30 focus:border-[#ea580c]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#44403c] mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30 focus:border-[#ea580c]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#44403c] mb-1">
                Password {mode === "signup" && <span className="text-[#78716c] font-normal">(min 8 characters)</span>}
              </label>
              <input
                type="password"
                required
                minLength={mode === "signup" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30 focus:border-[#ea580c]"
              />
            </div>

            {mode === "signup" && (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#44403c] mb-1">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#44403c] mb-1">Default budget (₹)</label>
                    <input
                      type="number"
                      min={50}
                      max={50000}
                      value={defaultBudgetInr}
                      onChange={(e) => setDefaultBudgetInr(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#44403c] mb-1">Delivery address</label>
                  <input
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full rounded-lg border border-[#d6d3d1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#44403c] mb-1.5">Dietary preference</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(["veg", "jain", "eggetarian", "nonveg"] as const).map((d) => (
                      <button
                        type="button"
                        key={d}
                        onClick={() => setDiet(d)}
                        className={`py-2 px-3 rounded-lg text-xs font-bold uppercase border transition-colors ${
                          diet === d
                            ? "bg-[#f0fdf4] border-[#15803d] text-[#15803d]"
                            : "bg-white border-[#d6d3d1] text-[#57534e] hover:bg-[#f3efe9]"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#44403c] mb-1.5 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#15803d]" />
                    Allergens to strictly block
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGEN_OPTIONS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          type="button"
                          key={a}
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                            active
                              ? "bg-[#fef2f2] border-[#dc2626] text-[#b91c1c]"
                              : "bg-white border-[#d6d3d1] text-[#57534e] hover:bg-[#f3efe9]"
                          }`}
                        >
                          {active ? `✕ ${a.replace("_", " ")}` : a.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === "signup" ? "Create account & open Genie" : "Log in to Genie"}
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
