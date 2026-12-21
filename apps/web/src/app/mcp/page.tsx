"use client";

import { useEffect, useState } from "react";
import { Plug, Database, KeyRound, Copy, Check, BarChart3 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { API_BASE_URL, apiFetch, MCP_PUBLIC_URL } from "@/lib/api";

const MCP_TOOLS = [
  { name: "search_restaurants", required: true, desc: "Search restaurants with diet, allergen, price, rating & real ETA filters." },
  { name: "get_menu", required: true, desc: "Return structured menu items with per-user safety compatibility." },
  { name: "add_to_cart", required: true, desc: "Add dish after hard backend diet, allergen, closed-restaurant & availability checks." },
  { name: "view_cart", required: true, desc: "Return server-priced cart with subtotal, GST, delivery fee, total & warnings." },
  { name: "preview_order", required: true, desc: "Generate expiring cryptographic confirmation_id tied to exact cart snapshot." },
  { name: "place_order", required: true, desc: "Atomic placement requiring valid confirmation_id (+ approval token above ₹2,000)." },
  { name: "track_order", required: true, desc: "Return live order lifecycle status and full event timeline." },
  { name: "cancel_order", required: true, desc: "Cancel owned order while in PLACED or ACCEPTED status." },
  { name: "update_cart_item", required: false, desc: "Set dish quantity for multi-turn edits (invalidates stale confirmation)." },
  { name: "remove_from_cart", required: false, desc: "Remove dish from cart (invalidates stale confirmation)." },
  { name: "approve_high_value_order", required: false, desc: "Record secondary explicit exact-amount approval for orders strictly above ₹2,000." },
];

interface EvalLatest {
  available: boolean;
  report: null | {
    datasetLabel: string;
    officialDatasetAvailable: boolean;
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
      body: JSON.stringify({ label: "mcp-inspector" }),
    });
    setIssuedToken(res.token);
  };

  const curlCmd = `curl -X POST ${API_BASE_URL}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'`;

  const inspectorConfig = JSON.stringify(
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
          <h1 className="text-2xl font-extrabold text-[#1c1917] flex items-center gap-2">
            <Plug className="w-6 h-6 text-[#ea580c]" /> MCP Server & Developer Hub
          </h1>
          <p className="text-sm text-[#78716c] mt-1">
            Streamable HTTP endpoint: <code className="font-mono text-[#1c1917] font-semibold">{MCP_PUBLIC_URL}</code>
          </p>
        </div>

        {/* Dataset Provenance */}
        <div className="rounded-2xl bg-white border border-[#e7e5e4] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${datasetInfo?.mode === "official" ? "bg-[#f0fdf4] text-[#15803d]" : "bg-[#fffbeb] text-[#b45309]"}`}>
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-[#1c1917]">
                Active Dataset Mode: <span className="uppercase">{datasetInfo?.mode ?? "mock"}</span>
              </div>
              <div className="text-xs text-[#57534e] mt-0.5">
                {datasetInfo?.mode === "official"
                  ? "Serving official competition dataset."
                  : "Serving SYNTHETIC DEVELOPMENT DATA (official dataset not yet imported)."}
                {" • "}
                {datasetInfo?.restaurantCount ?? 0} restaurants, {datasetInfo?.dishCount?.toLocaleString() ?? 0} dishes
              </div>
            </div>
          </div>
          <code className="text-[11px] font-mono bg-[#f3efe9] px-3 py-1.5 rounded-lg text-[#44403c]">
            npm run data:import:official
          </code>
        </div>

        {/* Token generation */}
        <div className="grid md:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-white border border-[#e7e5e4] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-[#1c1917]">Automated Eval Token Contract</h2>
              <button onClick={() => copy("curl", curlCmd)} className="text-xs font-semibold text-[#ea580c] flex items-center gap-1">
                {copied === "curl" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy
              </button>
            </div>
            <pre className="rounded-xl bg-[#1c1917] text-[#faf8f5] p-3.5 text-[11px] overflow-x-auto font-mono">
              {curlCmd}
            </pre>
            <p className="text-xs text-[#78716c]">
              Every invocation creates a fresh isolated user in PostgreSQL and returns <code className="font-mono">{`{"token": "..."}`}</code>.
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-[#e7e5e4] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-[#1c1917] flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#ea580c]" /> Connect Claude / Cursor / Inspector
              </h2>
              <button onClick={() => copy("cfg", inspectorConfig)} className="text-xs font-semibold text-[#ea580c] flex items-center gap-1">
                {copied === "cfg" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy
              </button>
            </div>
            <pre className="rounded-xl bg-[#1c1917] text-[#faf8f5] p-3.5 text-[11px] overflow-x-auto font-mono">
              {inspectorConfig}
            </pre>
            {user && (
              <button
                onClick={handleGenerateToken}
                className="px-3.5 py-1.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold"
              >
                Generate Personal Bearer Token
              </button>
            )}
          </div>
        </div>

        {/* Latest Eval Summary */}
        {evalReport?.available && evalReport.report && (
          <div className="rounded-2xl bg-white border border-[#e7e5e4] p-5 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-bold text-[#1c1917] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#15803d]" /> Latest Evaluation Run
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#fffbeb] border border-[#fde68a] text-[11px] font-semibold text-[#b45309]">
                {evalReport.report.datasetLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#faf8f5] p-3">
                <div className="text-xl font-extrabold text-[#15803d]">{evalReport.report.summary.taskSuccessRate.toFixed(1)}%</div>
                <div className="text-xs text-[#78716c]">Task success ({evalReport.report.summary.passedIntents}/{evalReport.report.summary.totalIntents})</div>
              </div>
              <div className="rounded-xl bg-[#faf8f5] p-3">
                <div className="text-xl font-extrabold text-[#1c1917]">{evalReport.report.summary.avgToolCalls.toFixed(2)}</div>
                <div className="text-xs text-[#78716c]">Avg MCP tool calls</div>
              </div>
              <div className="rounded-xl bg-[#faf8f5] p-3">
                <div className="text-xl font-extrabold text-[#1c1917]">{evalReport.report.summary.avgLatencyMs.toFixed(0)}ms</div>
                <div className="text-xs text-[#78716c]">Avg latency</div>
              </div>
              <div className="rounded-xl bg-[#faf8f5] p-3">
                <div className="text-xl font-extrabold text-[#1c1917]">
                  {Object.values(evalReport.report.summary.constraintViolations).reduce((a, b) => a + b, 0)}
                </div>
                <div className="text-xs text-[#78716c]">Safety violations</div>
              </div>
            </div>
          </div>
        )}

        {/* Tool Reference */}
        <div className="rounded-2xl bg-white border border-[#e7e5e4] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#e7e5e4] bg-[#faf8f5]">
            <h2 className="font-bold text-sm text-[#1c1917]">Registered MCP Tools (11)</h2>
          </div>
          <div className="divide-y divide-[#f3efe9]">
            {MCP_TOOLS.map((t) => (
              <div key={t.name} className="px-5 py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-sm font-semibold text-[#1c1917]">{t.name}</code>
                    {t.required ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#f0fdf4] text-[#15803d] text-[10px] font-bold">REQUIRED</span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-[#f3efe9] text-[#57534e] text-[10px] font-bold">SUPPORT</span>
                    )}
                  </div>
                  <p className="text-xs text-[#57534e] mt-0.5">{t.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
