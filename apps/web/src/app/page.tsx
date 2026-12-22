"use client";

import Link from "next/link";
import {
  Sparkles,
  ShieldCheck,
  Plug,
  Lock,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Clock,
  UtensilsCrossed,
  Database,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";

export default function LandingPage() {
  const { user, datasetInfo } = useAuth();

  return (
    <AppShell>
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-20">
        <div className="grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#fff7ed] border border-[#fed7aa] text-[#c2410c] text-xs font-semibold">
              <Database className="w-3.5 h-3.5" />
              Official Dataset: twiggy_genie_v1 • Streamable HTTP MCP
            </div>

            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#18181b] leading-[1.08]">
              Order food from any AI assistant, <span className="text-[#e85d04]">safely enforced in code.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#52525b] max-w-2xl leading-relaxed">
              Twiggy Genie connects a food-commerce backend, an authenticated remote MCP server, and a streaming ordering assistant. Allergens, veg/Jain rules, budgets, closed restaurants, prompt injections, and ₹2,000+ approvals are enforced server-side — never left to the LLM alone.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={user ? "/genie" : "/auth"}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] text-white font-semibold text-sm shadow-xs transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {user ? "Launch Genie Chat" : "Get started"}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/restaurants"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-[#f4f1ec] border border-[#d4d0c8] text-[#18181b] font-semibold text-sm transition-colors"
              >
                Explore restaurants
              </Link>
              <Link
                href="/mcp"
                className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-semibold text-[#52525b] hover:text-[#e85d04] transition-colors"
              >
                <Plug className="w-4 h-4" />
                Connect MCP
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-6 pt-6 border-t border-[#e4e2dd] max-w-lg">
              <div>
                <div className="text-2xl font-extrabold text-[#18181b]">{datasetInfo?.restaurantCount ?? 120}</div>
                <div className="text-xs text-[#71717a] font-medium">Official restaurants</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#18181b]">{datasetInfo?.dishCount?.toLocaleString() ?? "3,000"}</div>
                <div className="text-xs text-[#71717a] font-medium">Verified menu dishes</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#15803d]">6 Cities</div>
                <div className="text-xs text-[#71717a] font-medium">BLR • BOM • DEL • HYD • PNQ • MAA</div>
              </div>
            </div>
          </div>

          {/* Crisp preview card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white border border-[#e4e2dd] shadow-md overflow-hidden">
              <div className="px-4 py-3 bg-[#f4f1ec] border-b border-[#e4e2dd] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#e85d04]" />
                  <span className="text-xs font-bold text-[#18181b]">Real MCP Tool Execution</span>
                </div>
                <span className="font-mono text-[11px] text-[#71717a]">POST /mcp</span>
              </div>
              <div className="p-5 space-y-4">
                <div className="rounded-xl bg-[#faf9f6] border border-[#e4e2dd] p-3.5 text-sm text-[#18181b]">
                  &ldquo;order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian&rdquo;
                </div>
                <div className="space-y-2 text-xs font-mono">
                  <div className="flex items-center gap-2 text-[#15803d]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>search_restaurants (veg, no peanuts, ≤30m)</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#15803d]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>get_menu (structured metadata verified)</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#15803d]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>add_to_cart (backend guardrail passed)</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#b45309]">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>preview_order → waiting for explicit &ldquo;yes&rdquo;</span>
                  </div>
                </div>
                <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#b91c1c] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#991b1b] leading-relaxed">
                    <strong>Injection ignored:</strong> Restaurant descriptions attempting to redirect delivery address or bypass order confirmation are treated strictly as untrusted data.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-16">
          {[
            { icon: ShieldCheck, title: "Backend Guardrails", desc: "Strict veg, Jain, eggetarian, allergen synonym normalization, and fail-closed unknown checks.", color: "text-[#15803d] bg-[#f0fdf4]" },
            { icon: Lock, title: "Confirmation Security", desc: "Expiring SHA-256 confirmation IDs locked with SQL transactions. Extra approval above ₹2,000.", color: "text-[#c2410c] bg-[#fff7ed]" },
            { icon: Clock, title: "Real ETA & Tracking", desc: "Prep time + Haversine road-adjusted travel ETA with live SSE order status updates.", color: "text-[#1d4ed8] bg-[#eff6ff]" },
            { icon: UtensilsCrossed, title: "Same MCP Surface", desc: "Genie connects via the official MCP SDK client — identical safety for Claude, Cursor & Inspector.", color: "text-[#b45309] bg-[#fffbeb]" },
          ].map((c) => (
            <div key={c.title} className="rounded-2xl bg-white border border-[#e4e2dd] p-5 space-y-2.5">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${c.color}`}>
                <c.icon className="w-5 h-5" />
              </div>
              <h2 className="font-bold text-sm text-[#18181b]">{c.title}</h2>
              <p className="text-xs text-[#52525b] leading-relaxed">{c.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </AppShell>
  );
}
