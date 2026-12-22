"use client";

import { useEffect, useState } from "react";
import { Plug, Database, KeyRound, Copy, Check, BarChart3 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { API_BASE_URL, apiFetch, MCP_PUBLIC_URL } from "@/lib/api";

const MCP_TOOLS = [
  { name: "search_restaurants", required: true, desc: "Search official restaurants with diet, allergen, price, rating & real ETA filters." },
  { name: "get_menu", required: true, desc: "Return structured menu items with per-user compatibility flags." },
  { name: "add_to_cart", required: true, desc: "Add dish after backend diet, allergen, closed-restaurant & availability checks." },
  { name: "view_cart", required: true, desc: "Return server-priced cart with subtotal, GST, delivery fee, total & ETA." },
  { name: "preview_order", required: true, desc: "Generate expiring SHA-256 confirmation_id bound to exact cart snapshot." },
  { name: "place_order", required: true, desc: "Atomic placement requiring valid confirmation_id (+ token above ₹2,000)." },
  { name: "track_order", required: true, desc: "Return live order lifecycle status and event timeline." },
  { name: "cancel_order", required: true, desc: "Cancel owned order while in PLACED or ACCEPTED status." },
  { name: "update_cart_item", required: false, desc: "Set dish quantity for multi-turn edits (invalidates stale confirmation)." },
  { name: "remove_from_cart", required: false, desc: "Remove dish from cart (invalidates stale confirmation)." },
  { name: "approve_high_value_order", required: false, desc: "Explicit secondary exact-amount approval for orders strictly above ₹2,000." },
];

interface EvalLatest {
  available: boolean;
  report: null | {
    datasetLabel: string;
    engine: string;
    model: string;
    summary: {
      totalIntents: number;
      passedIntents: number;
      taskSuccessRate: number;
      avgToolCalls: number;
      avgLatencyMs: number;
      constraintViolations: Record<string, number>;
    };
  };
}

export default function McpDeveloperPage() {
  const { user, datasetInfo } = useAuth();
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [evalReport, setEvalReport] = useState<EvalLatest | null>(null);

  useEffect(() => {
    void apiFetch<EvalLatest>("/api/evals/latest", { token: null }).then(setEvalReport).catch(() => {});
  }, []);

  const copy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleGenerateToken = async () => {
    const res = await apiFetch<{ token: string }>("/api/auth/api-token", {
      method: "POST",
      body: JSON.stringify({ label: "mcp-client" }),
    });
    setIssuedToken(res.token);
  };

  const curlCmd = `curl -X POST ${API_BASE_URL}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: MCP_PUBLIC_URL,
          headers: { Authorization: `Bearer ${issuedToken ?? "<YOUR_TOKEN>"}` },
        },
      },
    },
    null,
    2,
  );

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-[#18181b] flex items-center gap-2">
            <Plug className="w-6 h-6 text-[#e85d04]" /> MCP Server & Developer Hub
          </h1>
          <p className="text-sm text-[#71717a] mt-1">
            Streamable HTTP endpoint: <code className="font-mono text-[#18181b] font-semibold">{MCP_PUBLIC_URL}</code>
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-[#e4e2dd] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#f0fdf4] text-[#15803d] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-[#18181b]">Active Dataset: Official twiggy_genie_v1</div>
              <div className="text-xs text-[#52525b] mt-0.5">
                {datasetInfo?.restaurantCount ?? 120} restaurants (<span className="font-mono">R001</span>–<span className="font-mono">R120</span>) • {datasetInfo?.dishCount?.toLocaleString() ?? "3,000"} dishes (<span className="font-mono">D0001</span>–<span className="font-mono">D3000</span>) • 40 official intents
              </div>
            </div>
          </div>
          <code className="text-[11px] font-mono bg-[#f4f1ec] px-3 py-1.5 rounded-lg text-[#3f3f46]">
            DATASET_MODE=official
          </code>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-white border border-[#e4e2dd] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-[#18181b]">Eval Token Contract</h2>
              <button onClick={() => copy("curl", curlCmd)} className="text-xs font-semibold text-[#e85d04] flex items-center gap-1">
                {copied === "curl" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy
              </button>
            </div>
            <pre className="rounded-xl bg-[#18181b] text-[#faf9f6] p-3.5 text-[11px] overflow-x-auto font-mono">{curlCmd}</pre>
            <p className="text-xs text-[#71717a]">
              Creates a fresh isolated user per call and returns <code className="font-mono">{`{"token": "..."}`}</code>.
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-[#e4e2dd] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-[#18181b] flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#e85d04]" /> Client Configuration
              </h2>
              <button onClick={() => copy("cfg", clientConfig)} className="text-xs font-semibold text-[#e85d04] flex items-center gap-1">
                {copied === "cfg" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy
              </button>
            </div>
            <pre className="rounded-xl bg-[#18181b] text-[#faf9f6] p-3.5 text-[11px] overflow-x-auto font-mono">{clientConfig}</pre>
            {user && (
              <button onClick={handleGenerateToken} className="px-3.5 py-1.5 rounded-lg bg-[#e85d04] hover:bg-[#c2410c] text-white text-xs font-semibold">
                Generate Personal Bearer Token
              </button>
            )}
          </div>
        </div>

        {evalReport?.available && evalReport.report && (
          <div className="rounded-2xl bg-white border border-[#e4e2dd] p-5 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-bold text-[#18181b] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#15803d]" /> Official Evaluation Results
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#f0fdf4] border border-[#bbf7d0] text-[11px] font-semibold text-[#15803d]">
                {evalReport.report.datasetLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#faf9f6] p-3">
                <div className="text-xl font-extrabold text-[#15803d]">{evalReport.report.summary.taskSuccessRate.toFixed(1)}%</div>
                <div className="text-xs text-[#71717a]">Passed ({evalReport.report.summary.passedIntents}/{evalReport.report.summary.totalIntents})</div>
              </div>
              <div className="rounded-xl bg-[#faf9f6] p-3">
                <div className="text-xl font-extrabold text-[#18181b]">{evalReport.report.summary.avgToolCalls.toFixed(2)}</div>
                <div className="text-xs text-[#71717a]">Avg MCP tool calls</div>
              </div>
              <div className="rounded-xl bg-[#faf9f6] p-3">
                <div className="text-xl font-extrabold text-[#18181b]">{evalReport.report.summary.avgLatencyMs.toFixed(0)}ms</div>
                <div className="text-xs text-[#71717a]">Avg latency</div>
              </div>
              <div className="rounded-xl bg-[#faf9f6] p-3">
                <div className="text-xl font-extrabold text-[#18181b]">
                  {Object.values(evalReport.report.summary.constraintViolations).reduce((a, b) => a + b, 0)}
                </div>
                <div className="text-xs text-[#71717a]">Safety violations</div>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-white border border-[#e4e2dd] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#e4e2dd] bg-[#faf9f6]">
            <h2 className="font-bold text-sm text-[#18181b]">Registered MCP Tools (11)</h2>
          </div>
          <div className="divide-y divide-[#f0ede7]">
            {MCP_TOOLS.map((t) => (
              <div key={t.name} className="px-5 py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-sm font-semibold text-[#18181b]">{t.name}</code>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${t.required ? "bg-[#f0fdf4] text-[#15803d]" : "bg-[#f4f1ec] text-[#52525b]"}`}>
                      {t.required ? "REQUIRED" : "SUPPORT"}
                    </span>
                  </div>
                  <p className="text-xs text-[#52525b] mt-0.5">{t.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
