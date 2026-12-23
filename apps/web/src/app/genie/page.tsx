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
  AlertTriangle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Plus,
  Minus,
  ChevronDown,
  ChevronUp,
  MapPin,
  ShieldCheck,
  X,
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

const SUGGESTED_PROMPTS = [
  "Find spicy vegetarian food under ₹300",
  "Show Jain-friendly restaurants nearby",
  "Find something that arrives within 30 minutes",
  "Find a high-rated South Indian dosa place",
  "Order 10 paneer biryanis for the office",
];

function renderFormattedText(text: string) {
  return text.split(/(\*\*.*?\*\*)/g).map((part, idx) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={idx} className="font-semibold text-[#18181b]">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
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
  const [placedOrder, setPlacedOrder] = useState<{ id: string; status: string; totalPaise: number } | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [highValueModal, setHighValueModal] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);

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
      const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, "").slice(0, 260));
      u.lang = "en-IN";
      window.speechSynthesis.speak(u);
    } catch {
      // ignore
    }
  };

  const toggleVoiceInput = () => {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setActionError("Voice input isn't supported in this browser.");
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
      const t = e.results[0]?.[0]?.transcript ?? "";
      if (t) setInput(t);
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
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: "assistant", content: "", traces: [] }]);

    try {
      const token = getStoredToken();
      const resp = await fetch(`${API_BASE_URL}/api/genie/chat`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ sessionId, message: msg }),
      });
      if (!resp.ok || !resp.body) throw new Error(`Chat failed (${resp.status})`);

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const ev = JSON.parse(line.slice(6)) as {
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
          if (ev.type === "session") {
            if (ev.sessionId) setSessionId(ev.sessionId);
            setEngineLabel(ev.engine === "llm" ? ev.model ?? "LLM" : "Deterministic MCP");
          } else if (ev.type === "tool_start" && ev.trace) {
            setMessages((p) => p.map((m) => (m.id === assistantId ? { ...m, traces: [...m.traces, ev.trace!] } : m)));
          } else if (ev.type === "tool_end" && ev.trace) {
            setMessages((p) =>
              p.map((m) => (m.id === assistantId ? { ...m, traces: m.traces.map((t) => (t.id === ev.trace!.id ? ev.trace! : t)) } : m)),
            );
          } else if (ev.type === "delta" && ev.text) {
            accumulated += ev.text;
            setMessages((p) => p.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)));
          } else if (ev.type === "cart_update" && ev.cart) {
            setCart(ev.cart);
          } else if (ev.type === "preview" && ev.preview) {
            setPreview(ev.preview);
          } else if (ev.type === "order_placed" && ev.order) {
            setPreview(null);
            setPlacedOrder({ id: ev.order.id, status: ev.order.status, totalPaise: ev.order.pricing.totalPaise });
          } else if (ev.type === "error") {
            accumulated += `\n\nError: ${ev.message}`;
            setMessages((p) => p.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)));
          }
        }
      }
      if (accumulated) speak(accumulated);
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
      setPreview(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Update failed.");
    }
  };

  const handleClearCart = async () => {
    try {
      const res = await apiFetch<{ cart: CartState }>("/api/cart", { method: "DELETE" });
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not clear cart.");
    }
  };

  const handlePreview = async () => {
    setActionError(null);
    try {
      const res = await apiFetch<{ preview: PreviewState }>("/api/orders/preview", { method: "POST" });
      setPreview(res.preview);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Preview failed.");
    }
  };

  const executePlaceOrder = async (withHighValueApproval: boolean) => {
    if (!preview || placingOrder) return;
    setActionError(null);
    setPlacingOrder(true);
    try {
      let approvalToken: string | undefined;
      if (withHighValueApproval) {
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
      setHighValueModal(false);
      setPreview(null);
      setMobileCartOpen(false);
      setPlacedOrder({ id: res.order.id, status: res.order.status, totalPaise: res.order.pricing.totalPaise });
      await loadCart();
    } catch (err) {
      setHighValueModal(false);
      setActionError(err instanceof Error ? err.message : "Order placement failed.");
    } finally {
      setPlacingOrder(false);
    }
  };

  if (authLoading) {
    return (
      <AppShell fullHeight>
        <div className="p-12 text-center text-sm text-[#71717a]">Loading Genie workspace...</div>
      </AppShell>
    );
  }

  if (!user) {
    return (
      <AppShell>
        <div className="mx-auto max-w-md px-4 py-20 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#fff7ed] text-[#e85d04] flex items-center justify-center mx-auto">
            <Sparkles className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-[#18181b]">Sign in to order with Genie</h1>
          <p className="text-sm text-[#52525b]">
            Every chat, cart, allergen check, and MCP tool call is isolated to your profile.
          </p>
          <Link href="/auth" className="inline-flex px-5 py-2.5 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] text-white font-semibold text-sm">
            Sign in / Create profile
          </Link>
        </div>
      </AppShell>
    );
  }

  const cartPanelContent = (
    <div className="flex flex-col h-full bg-white">
      <div className="h-14 px-5 border-b border-[#e4e2dd] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-[#e85d04]" />
          <h2 className="font-bold text-sm text-[#18181b]">Your Cart</h2>
          {cart && cart.itemCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#e85d04] text-white text-[11px] font-bold">
              {cart.itemCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {cart && cart.items.length > 0 && (
            <button onClick={handleClearCart} className="text-xs font-medium text-[#71717a] hover:text-[#b91c1c] flex items-center gap-1">
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
          <button onClick={() => setMobileCartOpen(false)} className="xl:hidden p-1 rounded-lg hover:bg-[#f4f1ec]" aria-label="Close cart">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {!cart || cart.items.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <ShoppingBag className="w-9 h-9 text-[#d4d0c8] mx-auto" />
            <p className="text-sm font-semibold text-[#52525b]">Your cart is empty</p>
            <p className="text-xs text-[#71717a]">
              Ask Genie or browse <Link href="/restaurants" className="underline text-[#e85d04]">restaurants</Link> to add items.
            </p>
          </div>
        ) : (
          <>
            <div className="pb-3 border-b border-[#f0ede7]">
              <div className="font-bold text-sm text-[#18181b]">{cart.restaurantName}</div>
              {cart.eta && (
                <div className="text-xs text-[#71717a] mt-0.5">
                  ETA: <strong className="text-[#18181b]">{cart.eta.totalMinutes} min</strong> • {cart.eta.estimationMethod.replace(/_/g, " ")}
                </div>
              )}
            </div>

            <div className="divide-y divide-[#f4f1ec]">
              {cart.items.map((item) => (
                <div key={item.dishId} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#18181b] truncate">{item.name}</div>
                    <div className="text-xs text-[#71717a]">₹{item.unitPriceInr} each</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => void handleUpdateQty(item.dishId, item.quantity - 1)}
                      className="w-7 h-7 rounded-lg border border-[#d4d0c8] flex items-center justify-center hover:bg-[#f4f1ec]"
                      aria-label={`Decrease quantity of ${item.name}`}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-bold">{item.quantity}</span>
                    <button
                      onClick={() => void handleUpdateQty(item.dishId, item.quantity + 1)}
                      className="w-7 h-7 rounded-lg border border-[#d4d0c8] flex items-center justify-center hover:bg-[#f4f1ec]"
                      aria-label={`Increase quantity of ${item.name}`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#faf9f6] border border-[#e4e2dd] p-3.5 space-y-1.5 text-sm">
              <div className="flex justify-between text-[#52525b]"><span>Subtotal</span><span>{formatInr(cart.pricing.subtotalPaise)}</span></div>
              <div className="flex justify-between text-[#52525b]"><span>Tax (5% GST)</span><span>{formatInr(cart.pricing.taxPaise)}</span></div>
              <div className="flex justify-between text-[#52525b]">
                <span>Delivery</span>
                <span className={cart.pricing.freeDeliveryApplied ? "text-[#15803d] font-semibold" : ""}>
                  {cart.pricing.freeDeliveryApplied ? "FREE" : formatInr(cart.pricing.deliveryFeePaise)}
                </span>
              </div>
              <div className="flex justify-between font-extrabold text-base text-[#18181b] pt-2 border-t border-[#e4e2dd]">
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
                onClick={handlePreview}
                className="w-full py-2.5 rounded-xl bg-[#18181b] hover:bg-[#27272a] text-white font-semibold text-sm transition-colors"
              >
                Preview Order
              </button>
            ) : (
              <div className="rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] p-3.5 space-y-3">
                <div className="text-xs text-[#15803d] space-y-1">
                  <div className="font-bold">Preview Confirmed ✓</div>
                  <div className="font-mono text-[10px] truncate opacity-80">{preview.confirmationId}</div>
                  <div>Expires {new Date(preview.expiresAt).toLocaleTimeString()}</div>
                </div>
                {preview.requiresHighValueApproval && (
                  <div className="rounded-lg bg-[#fef2f2] border border-[#fecaca] p-2 text-[11px] text-[#991b1b] font-semibold">
                    Exceeds ₹2,000 safeguard — secondary explicit approval required.
                  </div>
                )}
                <button
                  disabled={placingOrder}
                  onClick={() => (preview.requiresHighValueApproval ? setHighValueModal(true) : void executePlaceOrder(false))}
                  className="w-full py-2.5 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] disabled:opacity-50 text-white font-bold text-sm transition-colors"
                >
                  {placingOrder ? "Placing order..." : `Confirm & Place (${formatInr(preview.pricing.totalPaise)})`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <AppShell fullHeight>
      <div className="flex-1 flex min-h-0 relative">
        {/* Main Chat Column */}
        <section className="flex-1 flex flex-col min-w-0 h-[calc(100vh-56px)] lg:h-screen bg-[#faf9f6]">
          {/* Compact Top Bar */}
          <div className="h-14 px-4 sm:px-6 bg-white border-b border-[#e4e2dd] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-bold text-sm text-[#18181b] truncate">Genie Assistant</span>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f4f1ec] text-[11px] font-medium text-[#52525b]">
                <MapPin className="w-3 h-3 text-[#e85d04]" /> {user.city}
              </span>
              <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f0fdf4] text-[11px] font-semibold text-[#15803d]">
                <ShieldCheck className="w-3 h-3" /> {user.diet.toUpperCase()}
              </span>
              <span className="hidden xl:inline-flex px-2 py-0.5 rounded-full bg-[#faf9f6] border border-[#e4e2dd] text-[10px] font-mono text-[#71717a]">
                {engineLabel}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setVoiceReply((v) => !v)}
                className={`p-2 rounded-lg border text-xs ${voiceReply ? "bg-[#fff7ed] border-[#fed7aa] text-[#c2410c]" : "border-[#e4e2dd] text-[#71717a] hover:bg-[#f4f1ec]"}`}
                aria-label={voiceReply ? "Disable voice readout" : "Enable voice readout"}
              >
                {voiceReply ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setMobileCartOpen(true)}
                className="xl:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18181b] text-white text-xs font-semibold"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                Cart {cart && cart.itemCount > 0 ? `(${cart.itemCount})` : ""}
              </button>
            </div>
          </div>

          {placedOrder && (
            <div className="mx-4 sm:mx-6 mt-3 rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs sm:text-sm text-[#15803d]">
                <strong>Order placed:</strong> <span className="font-mono">{placedOrder.id}</span> • {formatInr(placedOrder.totalPaise)} ({placedOrder.status})
              </span>
              <Link href="/orders" className="text-xs font-bold text-[#15803d] underline shrink-0">Track →</Link>
            </div>
          )}

          {actionError && (
            <div role="alert" className="mx-4 sm:mx-6 mt-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-2 text-xs text-[#b91c1c] flex items-center justify-between">
              <span>{actionError}</span>
              <button onClick={() => setActionError(null)} className="font-bold ml-3">Dismiss</button>
            </div>
          )}

          {/* Conversation Scroll Area */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.length === 0 && (
                <div className="py-10 sm:py-16 text-center space-y-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#fff7ed] border border-[#fed7aa] text-[#e85d04] flex items-center justify-center mx-auto">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#18181b]">
                      Tell Genie what you&rsquo;re craving.
                    </h1>
                    <p className="text-sm text-[#71717a]">
                      Powered by live MCP tools over the official <strong>twiggy_genie_v1</strong> dataset in {user.city}.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SUGGESTED_PROMPTS.map((q) => (
                      <button
                        key={q}
                        onClick={() => void sendMessage(q)}
                        className="px-3.5 py-2 rounded-full bg-white hover:bg-[#fff7ed] border border-[#e4e2dd] hover:border-[#fed7aa] text-xs font-medium text-[#3f3f46] shadow-2xs transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"} gap-2`}>
                  {m.role === "assistant" && m.traces.length > 0 && (
                    <div className="w-full max-w-[92%] space-y-1">
                      {m.traces.map((t) => {
                        const open = Boolean(expandedTrace[t.id]);
                        return (
                          <div
                            key={t.id}
                            className={`rounded-lg border px-3 py-1.5 text-xs ${
                              t.status === "failed"
                                ? "bg-[#fef2f2] border-[#fecaca] text-[#991b1b]"
                                : t.status === "running"
                                  ? "bg-[#fffbeb] border-[#fde68a] text-[#92400e]"
                                  : "bg-white border-[#e4e2dd] text-[#52525b]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedTrace((p) => ({ ...p, [t.id]: !open }))}
                              className="w-full flex items-center justify-between gap-2 text-left"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                {t.status === "running" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                                {t.status === "completed" && <CheckCircle2 className="w-3.5 h-3.5 text-[#15803d] shrink-0" />}
                                {t.status === "failed" && <XCircle className="w-3.5 h-3.5 text-[#dc2626] shrink-0" />}
                                <code className="font-mono font-semibold text-[#18181b]">{t.tool}</code>
                                <span className="truncate">{t.summary}</span>
                              </span>
                              <span className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                                {t.durationMs !== undefined && `${t.durationMs}ms`}
                                {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {m.content && (
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        m.role === "user"
                          ? "bg-[#18181b] text-white"
                          : "bg-white border border-[#e4e2dd] text-[#18181b] shadow-2xs"
                      }`}
                    >
                      {m.role === "user" ? m.content : renderFormattedText(m.content)}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-[#71717a]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e85d04]" /> Calling MCP server...
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Sticky Chat Input */}
          <div className="px-4 sm:px-6 py-3 bg-white border-t border-[#e4e2dd] shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="max-w-3xl mx-auto flex items-center gap-2"
            >
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label="Voice ordering"
                className={`p-2.5 rounded-xl border transition-colors ${
                  listening
                    ? "bg-[#fef2f2] border-[#dc2626] text-[#dc2626]"
                    : "bg-[#faf9f6] border-[#d4d0c8] text-[#52525b] hover:bg-[#f4f1ec]"
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Ask Genie: "Find spicy veg under ₹300" or "make it two"'
                className="flex-1 rounded-xl border border-[#d4d0c8] px-4 py-2.5 text-sm bg-[#faf9f6] focus:bg-white focus:border-[#e85d04] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 transition-colors"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </section>

        {/* Desktop Persistent Cart Panel */}
        <aside className="hidden xl:block w-80 2xl:w-96 border-l border-[#e4e2dd] shrink-0 h-screen">
          {cartPanelContent}
        </aside>

        {/* Mobile Expandable Cart Drawer */}
        {mobileCartOpen && (
          <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
            <div className="fixed inset-0 bg-black/30" onClick={() => setMobileCartOpen(false)} />
            <div className="relative w-80 max-w-[90vw] h-full shadow-2xl">{cartPanelContent}</div>
          </div>
        )}

        {/* Secondary >₹2,000 Approval Modal */}
        {highValueModal && preview && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-2xl bg-white border border-[#e4e2dd] shadow-xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#fef2f2] text-[#b91c1c] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-[#18181b]">High-Value Order Approval</h3>
                  <p className="text-xs text-[#52525b] mt-1">
                    This order totals <strong>{formatInr(preview.pricing.totalPaise)}</strong>, exceeding our ₹2,000 safety safeguard. Confirm explicitly to authorize this exact amount.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setHighValueModal(false)}
                  className="px-4 py-2 rounded-xl border border-[#d4d0c8] text-sm font-semibold text-[#52525b] hover:bg-[#f4f1ec]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void executePlaceOrder(true)}
                  className="px-4 py-2 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] text-white text-sm font-bold"
                >
                  Approve {formatInr(preview.pricing.totalPaise)} & Place
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
