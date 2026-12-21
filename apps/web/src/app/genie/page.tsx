"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Send,
  Sparkles,
  CheckCircle2,
  XCircle,
  Loader2,
  ShoppingBag,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Plus,
  Minus,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { API_BASE_URL, apiFetch, formatInr, getStoredToken } from "@/lib/api";

interface ToolTrace {
  id: string;
  tool: string;
  label: string;
  status: "running" | "completed" | "failed";
  summary: string;
  durationMs?: number;
  errorCode?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  traces: ToolTrace[];
  engine?: string;
}

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPriceInr: number;
  lineTotalPaise: number;
  spiceLevel: string;
  dietType: string | null;
}

interface CartState {
  cartId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpen: boolean | null;
  items: CartItem[];
  pricing: {
    subtotalPaise: number;
    taxPaise: number;
    deliveryFeePaise: number;
    totalPaise: number;
    totalInr: number;
    freeDeliveryApplied: boolean;
  };
  eta: { totalMinutes: number; estimationMethod: string } | null;
  itemCount: number;
  warnings: string[];
}

interface PreviewState {
  confirmationId: string;
  expiresAt: string;
  restaurant: { id: string; name: string; city: string; isOpen: boolean };
  pricing: CartState["pricing"];
  eta: { totalMinutes: number };
  requiresHighValueApproval: boolean;
  approvalMessage: string | null;
  warnings: string[];
}

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Make it two",
  "Swap it for something less spicy",
  "Order food.",
  "Bhai ek spicy veg meal under ₹350 dikhao",
  "Yes, order it",
];

function renderSimpleMarkdown(text: string) {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return parts.map((p, idx) => {
    if (p.startsWith("**") && p.endsWith("**")) {
      return <strong key={idx} className="font-semibold text-[#1c1917]">{p.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{p}</span>;
  });
}

export default function GenieChatPage() {
  const { user, loading: authLoading } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [engineLabel, setEngineLabel] = useState<string>("MCP Agent");
  const [cart, setCart] = useState<CartState | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [placedOrderBanner, setPlacedOrderBanner] = useState<{ id: string; status: string; totalPaise: number } | null>(null);

  // Bonus: Voice ordering (Web Speech API)
  const [listening, setListening] = useState(false);
  const [voiceReply, setVoiceReply] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadCart = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ cart: CartState }>("/api/cart");
      setCart(res.cart);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    void loadCart();
  }, [loadCart]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const speak = (text: string) => {
    if (!voiceReply || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const plain = text.replace(/\*\*/g, "").slice(0, 280);
      const utter = new SpeechSynthesisUtterance(plain);
      utter.lang = "en-IN";
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const toggleVoiceInput = () => {
    if (typeof window === "undefined") return;
    const SpeechRec = (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setActionError("Voice input is not supported in this browser. Try Chrome or Edge.");
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onend: () => void;
      onerror: () => void;
      start: () => void;
    };
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? "";
      if (transcript) setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const sendMessage = async (textOverride?: string) => {
    const msg = (textOverride ?? input).trim();
    if (!msg || sending || !user) return;
    setActionError(null);
    setInput("");
    setSending(true);

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: "user", content: msg, traces: [] };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessage = { id: assistantId, role: "assistant", content: "", traces: [] };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const token = getStoredToken();
      const resp = await fetch(`${API_BASE_URL}/api/genie/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ sessionId, message: msg }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`Chat request failed (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const event = JSON.parse(line.slice(6)) as {
            type: string;
            sessionId?: string;
            engine?: string;
            model?: string;
            trace?: ToolTrace;
            text?: string;
            cart?: CartState;
            preview?: PreviewState;
            order?: { id: string; status: string; pricing: { totalPaise: number } };
            message?: string;
          };

          if (event.type === "session") {
            if (event.sessionId) setSessionId(event.sessionId);
            setEngineLabel(event.engine === "llm" ? `LLM (${event.model})` : "Deterministic MCP Planner");
          } else if (event.type === "tool_start" && event.trace) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, traces: [...m.traces, event.trace!] } : m,
              ),
            );
          } else if (event.type === "tool_end" && event.trace) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      traces: m.traces.map((t) => (t.id === event.trace!.id ? event.trace! : t)),
                    }
                  : m,
              ),
            );
          } else if (event.type === "delta" && event.text) {
            accumulatedText += event.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: accumulatedText } : m,
              ),
            );
          } else if (event.type === "cart_update" && event.cart) {
            setCart(event.cart);
          } else if (event.type === "preview" && event.preview) {
            setPreview(event.preview);
          } else if (event.type === "order_placed" && event.order) {
            setPreview(null);
            setPlacedOrderBanner({
              id: event.order.id,
              status: event.order.status,
              totalPaise: event.order.pricing.totalPaise,
            });
          } else if (event.type === "error") {
            accumulatedText += `\n\nError: ${event.message}`;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: accumulatedText } : m,
              ),
            );
          }
        }
      }

      if (accumulatedText) speak(accumulatedText);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to reach Genie.");
    } finally {
      setSending(false);
    }
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    setActionError(null);
    try {
      const res = await apiFetch<{ cart: CartState }>(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });
      setCart(res.cart);
      setPreview(null); // Cart edit invalidates prior preview
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Update failed");
    }
  };

  const handleClearCart = async () => {
    try {
      const res = await apiFetch<{ cart: CartState }>("/api/cart", { method: "DELETE" });
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Clear cart failed");
    }
  };

  const handlePreviewOrder = async () => {
    setActionError(null);
    try {
      const res = await apiFetch<{ preview: PreviewState }>("/api/orders/preview", { method: "POST" });
      setPreview(res.preview);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Preview failed");
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    setActionError(null);
    try {
      let approvalToken: string | undefined;
      if (preview.requiresHighValueApproval) {
        const ok = window.confirm(
          `HIGH-VALUE ORDER SAFEGUARD\n\nThis order totals ${formatInr(preview.pricing.totalPaise)}, exceeding ₹2,000.\nClick OK to explicitly approve this exact amount.`,
        );
        if (!ok) return;
        const appRes = await apiFetch<{ approval: { highValueApprovalToken: string } }>(
          `/api/orders/confirmations/${encodeURIComponent(preview.confirmationId)}/approve`,
          {
            method: "POST",
            body: JSON.stringify({ approved_total_inr: preview.pricing.totalInr }),
          },
        );
        approvalToken = appRes.approval.highValueApprovalToken;
      }

      const res = await apiFetch<{ order: { id: string; status: string; pricing: { totalPaise: number } } }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          confirmation_id: preview.confirmationId,
          ...(approvalToken ? { high_value_approval_token: approvalToken } : {}),
        }),
      });
      setPreview(null);
      setPlacedOrderBanner({
        id: res.order.id,
        status: res.order.status,
        totalPaise: res.order.pricing.totalPaise,
      });
      await loadCart();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Order placement failed");
    }
  };

  if (authLoading) {
    return (
      <AppShell>
        <div className="p-12 text-center text-sm text-[#78716c]">Loading Genie workspace...</div>
      </AppShell>
    );
  }

  if (!user) {
    return (
      <AppShell>
        <div className="mx-auto max-w-lg px-4 py-20 text-center space-y-4">
          <Sparkles className="w-10 h-10 text-[#ea580c] mx-auto" />
          <h1 className="text-2xl font-extrabold text-[#1c1917]">Sign in to chat with Genie</h1>
          <p className="text-sm text-[#57534e]">
            Every cart, conversation, and MCP tool call is isolated per authenticated user profile.
          </p>
          <Link
            href="/auth"
            className="inline-flex px-5 py-2.5 rounded-xl bg-[#ea580c] text-white font-semibold text-sm hover:bg-[#c2410c]"
          >
            Sign in / Create profile
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-5">
        {placedOrderBanner && (
          <div className="mb-4 rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
            <div className="text-sm text-[#15803d]">
              <strong>Order placed!</strong> <span className="font-mono">{placedOrderBanner.id}</span> • {formatInr(placedOrderBanner.totalPaise)} • Status: <strong>{placedOrderBanner.status}</strong>
            </div>
            <Link href="/orders" className="text-xs font-bold text-[#15803d] underline">
              Track live status →
            </Link>
          </div>
        )}

        {actionError && (
          <div className="mb-4 rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-2.5 text-sm text-[#b91c1c] flex items-center justify-between">
            <span>{actionError}</span>
            <button onClick={() => setActionError(null)} className="text-xs font-bold ml-4">Dismiss</button>
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Chat Area */}
          <div className="lg:col-span-8 flex flex-col rounded-2xl bg-white border border-[#e7e5e4] shadow-xs h-[calc(100vh-140px)] min-h-[540px] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#e7e5e4] flex items-center justify-between gap-2 bg-[#faf8f5]">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#ea580c] shrink-0" />
                <span className="font-bold text-sm text-[#1c1917] truncate">Hi {user.name.split(" ")[0]} — Genie AI</span>
                <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-[#f3efe9] text-[10px] font-mono text-[#57534e]">
                  {engineLabel}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setVoiceReply((v) => !v)}
                  title={voiceReply ? "Disable voice readout" : "Enable voice readout"}
                  className={`p-1.5 rounded-lg border text-xs ${voiceReply ? "bg-[#fff7ed] border-[#fed7aa] text-[#c2410c]" : "border-[#e7e5e4] text-[#78716c]"}`}
                >
                  {voiceReply ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f0fdf4] border border-[#bbf7d0] text-[11px] font-semibold text-[#15803d]">
                  <ShieldCheck className="w-3 h-3" /> {user.diet.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {messages.length === 0 && (
                <div className="py-8 max-w-xl mx-auto text-center space-y-5">
                  <div className="w-12 h-12 rounded-2xl bg-[#fff7ed] text-[#ea580c] flex items-center justify-center mx-auto">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[#1c1917]">What are you craving in {user.city}?</h2>
                    <p className="text-sm text-[#78716c] mt-1">
                      Genie calls the live <code className="font-mono text-xs">/mcp</code> server with your profile ({user.diet}
                      {user.allergens.length ? `, blocking ${user.allergens.join(", ")}` : ""}, default ₹{user.defaultBudgetInr}).
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {QUICK_PROMPTS.map((q) => (
                      <button
                        key={q}
                        onClick={() => void sendMessage(q)}
                        className="px-3 py-1.5 rounded-full bg-[#faf8f5] hover:bg-[#fff7ed] border border-[#e7e5e4] hover:border-[#fed7aa] text-xs font-medium text-[#44403c] transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"} gap-2`}>
                  {/* Tool Trace cards */}
                  {m.role === "assistant" && m.traces.length > 0 && (
                    <div className="w-full max-w-[92%] space-y-1.5">
                      {m.traces.map((t) => {
                        const isOpen = Boolean(expandedTrace[t.id]);
                        return (
                          <div
                            key={t.id}
                            className={`rounded-lg border px-3 py-1.5 text-xs ${
                              t.status === "failed"
                                ? "bg-[#fef2f2] border-[#fecaca] text-[#991b1b]"
                                : t.status === "running"
                                  ? "bg-[#fffbeb] border-[#fde68a] text-[#92400e]"
                                  : "bg-[#faf8f5] border-[#e7e5e4] text-[#44403c]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedTrace((p) => ({ ...p, [t.id]: !isOpen }))}
                              className="w-full flex items-center justify-between gap-2 text-left"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {t.status === "running" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                                {t.status === "completed" && <CheckCircle2 className="w-3.5 h-3.5 text-[#15803d] shrink-0" />}
                                {t.status === "failed" && <XCircle className="w-3.5 h-3.5 text-[#dc2626] shrink-0" />}
                                <span className="font-mono font-semibold">{t.tool}</span>
                                <span className="truncate text-[#78716c]">{t.summary}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-[#78716c]">
                                {t.durationMs !== undefined && <span>{t.durationMs}ms</span>}
                                {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </div>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {m.content && (
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        m.role === "user"
                          ? "bg-[#1c1917] text-white"
                          : "bg-[#f3efe9] text-[#1c1917]"
                      }`}
                    >
                      {m.role === "user" ? m.content : renderSimpleMarkdown(m.content)}
                    </div>
                  )}
                </div>
              ))}
              {sending && (
                <div className="flex items-center gap-2 text-xs text-[#78716c]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
                  Running MCP tools...
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="p-3 border-t border-[#e7e5e4] bg-white flex items-center gap-2"
            >
              <button
                type="button"
                onClick={toggleVoiceInput}
                title="Voice ordering (Speech-to-Text)"
                className={`p-2.5 rounded-xl border transition-colors ${
                  listening
                    ? "bg-[#fef2f2] border-[#dc2626] text-[#dc2626]"
                    : "bg-[#faf8f5] border-[#d6d3d1] text-[#57534e] hover:bg-[#f3efe9]"
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Try: "Order something spicy under ₹300, no peanuts" or "make it two"'
                className="flex-1 rounded-xl border border-[#d6d3d1] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ea580c]/30 focus:border-[#ea580c]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 transition-colors"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>

          {/* Live Cart & Preview Panel */}
          <div className="lg:col-span-4 rounded-2xl bg-white border border-[#e7e5e4] shadow-xs overflow-hidden sticky top-20">
            <div className="px-5 py-3.5 border-b border-[#e7e5e4] bg-[#faf8f5] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#ea580c]" />
                <h2 className="font-bold text-sm text-[#1c1917]">Live Cart</h2>
                {cart && cart.itemCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#ea580c] text-white text-[11px] font-bold">
                    {cart.itemCount}
                  </span>
                )}
              </div>
              {cart && cart.items.length > 0 && (
                <button
                  onClick={handleClearCart}
                  className="text-xs text-[#78716c] hover:text-[#b91c1c] flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear
                </button>
              )}
            </div>

            <div className="p-5 space-y-4">
              {!cart || cart.items.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <ShoppingBag className="w-8 h-8 text-[#d6d3d1] mx-auto" />
                  <p className="text-sm font-medium text-[#78716c]">Your cart is empty</p>
                  <p className="text-xs text-[#a8a29e]">
                    Ask Genie or browse <Link href="/restaurants" className="underline text-[#ea580c]">restaurants</Link> to add safe dishes.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <div className="font-bold text-sm text-[#1c1917]">{cart.restaurantName}</div>
                    {cart.eta && (
                      <div className="text-xs text-[#78716c] mt-0.5">
                        Est. delivery: <strong>{cart.eta.totalMinutes} min</strong> ({cart.eta.estimationMethod.replace(/_/g, " ")})
                      </div>
                    )}
                  </div>

                  <div className="divide-y divide-[#f3efe9] border-y border-[#f3efe9]">
                    {cart.items.map((item) => (
                      <div key={item.dishId} className="py-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#1c1917] truncate">{item.name}</div>
                          <div className="text-xs text-[#78716c]">
                            ₹{item.unitPriceInr} • {item.spiceLevel}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => void handleUpdateQty(item.dishId, item.quantity - 1)}
                            className="w-6 h-6 rounded-md border border-[#d6d3d1] flex items-center justify-center hover:bg-[#f3efe9]"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-5 text-center text-xs font-bold">{item.quantity}</span>
                          <button
                            onClick={() => void handleUpdateQty(item.dishId, item.quantity + 1)}
                            className="w-6 h-6 rounded-md border border-[#d6d3d1] flex items-center justify-center hover:bg-[#f3efe9]"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5 text-sm">
                    <div className="flex justify-between text-[#57534e]">
                      <span>Subtotal</span>
                      <span>{formatInr(cart.pricing.subtotalPaise)}</span>
                    </div>
                    <div className="flex justify-between text-[#57534e]">
                      <span>GST / Tax (5%)</span>
                      <span>{formatInr(cart.pricing.taxPaise)}</span>
                    </div>
                    <div className="flex justify-between text-[#57534e]">
                      <span>Delivery fee</span>
                      <span className={cart.pricing.freeDeliveryApplied ? "text-[#15803d] font-semibold" : ""}>
                        {cart.pricing.freeDeliveryApplied ? "FREE" : formatInr(cart.pricing.deliveryFeePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between font-extrabold text-base text-[#1c1917] pt-2 border-t border-[#e7e5e4]">
                      <span>Total</span>
                      <span>{formatInr(cart.pricing.totalPaise)}</span>
                    </div>
                  </div>

                  {cart.warnings.length > 0 && (
                    <div className="rounded-xl bg-[#fffbeb] border border-[#fde68a] p-3 space-y-1">
                      {cart.warnings.map((w, idx) => (
                        <div key={idx} className="text-xs text-[#92400e] flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {!preview ? (
                    <button
                      onClick={handlePreviewOrder}
                      className="w-full py-2.5 rounded-xl bg-[#1c1917] hover:bg-[#292524] text-white font-semibold text-sm transition-colors"
                    >
                      Generate Order Preview
                    </button>
                  ) : (
                    <div className="rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] p-3.5 space-y-3">
                      <div className="text-xs text-[#15803d] space-y-1">
                        <div className="font-bold">Preview Verified ✓</div>
                        <div className="font-mono text-[10px] truncate opacity-80">
                          ID: {preview.confirmationId}
                        </div>
                        <div>Expires: {new Date(preview.expiresAt).toLocaleTimeString()}</div>
                      </div>
                      {preview.requiresHighValueApproval && (
                        <div className="rounded-lg bg-[#fef2f2] border border-[#fecaca] p-2 text-[11px] text-[#991b1b] font-medium">
                          Exceeds ₹2,000 safeguard — secondary explicit approval will be requested.
                        </div>
                      )}
                      <button
                        onClick={handlePlaceOrder}
                        className="w-full py-2.5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white font-bold text-sm transition-colors"
                      >
                        Confirm & Place Order ({formatInr(preview.pricing.totalPaise)})
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
