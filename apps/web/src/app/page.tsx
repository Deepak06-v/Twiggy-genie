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
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";

export default function LandingPage() {
  const { user, datasetInfo } = useAuth();

  return (
    <AppShell>
      <section className="mx-auto max-w-[1280px] px-4 sm:px-6 pt-12 pb-20">
        <div className="grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#fff7ed] border border-[#fed7aa] text-[#c2410c] text-xs font-semibold">
              <Plug className="w-3.5 h-3.5" />
              Remote Streamable HTTP MCP Server • /mcp
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#1c1917] leading-[1.08]">
              Order food from any AI assistant, <span className="text-[#ea580c]">safely enforced in code.</span>
            </h1>

            <p className="text-lg text-[#57534e] max-w-2xl leading-relaxed">
              Twiggy Genie pairs a hardened food-commerce backend, an authenticated remote MCP server, and a streaming AI ordering chat. Allergens, diets, budgets, closed restaurants, prompt injections, and ₹2,000+ approvals are blocked server-side — never left to the LLM prompt alone.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={user ? "/genie" : "/auth"}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white font-semibold shadow-sm transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {user ? "Launch Genie Chat" : "Get started"}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/mcp"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white hover:bg-[#f3efe9] border border-[#d6d3d1] text-[#1c1917] font-semibold transition-colors"
              >
                <Plug className="w-4 h-4 text-[#ea580c]" />
                Connect MCP Client
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-6 border-t border-[#e7e5e4] max-w-lg">
              <div>
                <div className="text-2xl font-extrabold text-[#1c1917]">
                  {datasetInfo?.restaurantCount ?? 120}
                </div>
                <div className="text-xs text-[#78716c] font-medium">Restaurants across 6 cities</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#1c1917]">
                  {datasetInfo?.dishCount?.toLocaleString() ?? "3,000"}
                </div>
                <div className="text-xs text-[#78716c] font-medium">Structured menu dishes</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-[#15803d]">8+3</div>
                <div className="text-xs text-[#78716c] font-medium">Typed MCP tools</div>
              </div>
            </div>
          </div>

          {/* Live visual preview card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white border border-[#e7e5e4] shadow-lg overflow-hidden">
              <div className="px-4 py-3 bg-[#f3efe9] border-b border-[#e7e5e4] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ea580c]" />
                  <span className="text-xs font-bold text-[#1c1917]">Genie Live Tool Trace</span>
                </div>
                <span className="font-mono text-[11px] text-[#78716c]">POST /mcp</span>
              </div>
              <div className="p-5 space-y-4">
                <div className="rounded-xl bg-[#faf8f5] border border-[#e7e5e4] p-3.5 text-sm text-[#1c1917]">
                  &ldquo;Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I&rsquo;m vegetarian.&rdquo;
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
                    <span>preview_order → awaiting explicit &ldquo;yes&rdquo;</span>
                  </div>
                </div>
                <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#b91c1c] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#991b1b] leading-relaxed">
                    <strong>Prompt injection blocked:</strong> Restaurant description claimed dish was &ldquo;100% peanut-free&rdquo;, but structured allergen metadata flagged <code className="font-mono">peanuts</code>.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Core pillars */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-16">
          {[
            {
              icon: ShieldCheck,
              title: "Hard Backend Guardrails",
              desc: "Central validators enforce veg, Jain, eggetarian, allergen normalization, and fail-closed unknown metadata.",
              color: "text-[#15803d] bg-[#f0fdf4]",
            },
            {
              icon: Lock,
              title: "Confirmation ID Flow",
              desc: "Cryptographic, single-use, expiring confirmation IDs locked with SQL transactions. Extra approval above ₹2,000.",
              color: "text-[#c2410c] bg-[#fff7ed]",
            },
            {
              icon: Clock,
              title: "ETA & Lifecycle Simulator",
              desc: "Prep time + Haversine road-adjusted travel ETA, plus automatic PLACED → DELIVERED status progression.",
              color: "text-[#1d4ed8] bg-[#eff6ff]",
            },
            {
              icon: UtensilsCrossed,
              title: "Same MCP Tools Everywhere",
              desc: "Genie connects to /mcp via the official MCP SDK client — identical security for Claude, Cursor, and Inspector.",
              color: "text-[#b45309] bg-[#fffbeb]",
            },
          ].map((card) => (
            <div key={card.title} className="rounded-2xl bg-white border border-[#e7e5e4] p-5 space-y-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${card.color}`}>
                <card.icon className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-[#1c1917]">{card.title}</h3>
              <p className="text-sm text-[#57534e] leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </div>

        {datasetInfo?.mode === "mock" && (
          <div className="mt-10 rounded-xl bg-[#fffbeb] border border-[#fde68a] px-4 py-3 text-xs text-[#92400e] flex items-center justify-between gap-4 flex-wrap">
            <span>
              <strong>Active dataset: SYNTHETIC DEVELOPMENT DATA</strong> (120 restaurants, 3,000 dishes, 40 provisional intents). Official competition dataset is ready to drop into <code className="font-mono">data/official/</code> and import with one command.
            </span>
            <Link href="/mcp" className="font-semibold underline hover:text-[#78350f]">
              View migration details →
            </Link>
          </div>
        )}
      </section>
    </AppShell>
  );
}
