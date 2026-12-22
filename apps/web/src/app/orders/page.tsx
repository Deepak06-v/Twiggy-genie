"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Package, Clock, CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { API_BASE_URL, apiFetch, formatInr, getStoredToken } from "@/lib/api";

const STEPS = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

interface OrderData {
  id: string;
  restaurantName: string;
  status: string;
  deliveryAddress: string;
  estimatedEtaMinutes: number;
  highValueApproved: boolean;
  pricing: { subtotalPaise: number; taxPaise: number; deliveryFeePaise: number; totalPaise: number };
  items: Array<{ dishId: string; name: string; quantity: number; lineTotalPaise: number }>;
  createdAt: string;
  cancelledReason: string | null;
  timeline: Array<{ newStatus: string; note: string | null; source: string; createdAt: string }>;
}

export default function OrdersPage() {
  const { user, loading: authLoading } = useAuth();
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ orders: OrderData[] }>("/api/orders");
      setOrders(res.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load orders.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadOrders();
    const timer = setInterval(() => void loadOrders(), 5000);
    return () => clearInterval(timer);
  }, [loadOrders]);

  useEffect(() => {
    const active = orders.find((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
    const token = getStoredToken();
    if (!active || !token) return;

    const controller = new AbortController();
    (async () => {
      try {
        const resp = await fetch(`${API_BASE_URL}/api/orders/${active.id}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!resp.body) return;
        const reader = resp.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data: "));
            if (!line) continue;
            const ev = JSON.parse(line.slice(6)) as { type: string; order?: OrderData };
            if (ev.type === "order_update" && ev.order) {
              setOrders((prev) => prev.map((o) => (o.id === ev.order!.id ? ev.order! : o)));
            }
          }
        }
      } catch {
        // aborted on unmount
      }
    })();

    return () => controller.abort();
  }, [orders.map((o) => `${o.id}:${o.status}`).join(",")]);

  const handleCancel = async (orderId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ order: OrderData }>(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled by user" }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order.");
    }
  };

  if (authLoading) return <AppShell><div className="p-12 text-center text-sm text-[#71717a]">Loading...</div></AppShell>;
  if (!user) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
          <h1 className="text-xl font-bold">Sign in to view your orders</h1>
          <Link href="/auth" className="inline-flex px-5 py-2.5 rounded-xl bg-[#e85d04] text-white font-semibold text-sm">
            Sign in
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#18181b]">My Orders</h1>
            <p className="text-sm text-[#71717a]">Live status updates streamed automatically via SSE.</p>
          </div>
          <button
            onClick={() => void loadOrders()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#d4d0c8] text-xs font-semibold text-[#3f3f46] hover:bg-[#f4f1ec]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-2.5 text-sm text-[#b91c1c]">
            {error}
          </div>
        )}

        {loading && orders.length === 0 ? (
          <div className="py-16 text-center text-sm text-[#71717a]">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-[#e4e2dd] p-12 text-center space-y-3">
            <Package className="w-9 h-9 text-[#d4d0c8] mx-auto" />
            <p className="text-sm font-medium text-[#52525b]">No orders placed yet.</p>
            <Link href="/genie" className="inline-flex px-4 py-2 rounded-xl bg-[#e85d04] text-white text-sm font-semibold">
              Order with Genie →
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((o) => {
              const currentStep = STEPS.findIndex((s) => s.key === o.status);
              const cancellable = o.status === "PLACED" || o.status === "ACCEPTED";
              return (
                <div key={o.id} className="rounded-2xl bg-white border border-[#e4e2dd] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="font-bold text-[#18181b]">{o.restaurantName}</h2>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            o.status === "CANCELLED"
                              ? "bg-[#fef2f2] text-[#b91c1c]"
                              : o.status === "DELIVERED"
                                ? "bg-[#f0fdf4] text-[#15803d]"
                                : "bg-[#fff7ed] text-[#c2410c]"
                          }`}
                        >
                          {o.status.replace(/_/g, " ")}
                        </span>
                        {o.highValueApproved && (
                          <span className="px-2 py-0.5 rounded-full bg-[#eff6ff] text-[#1d4ed8] text-[10px] font-bold">
                            &gt;₹2,000 Approved
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-[#71717a] mt-0.5">
                        {o.id} • {new Date(o.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold text-[#18181b]">{formatInr(o.pricing.totalPaise)}</div>
                      <div className="text-xs text-[#71717a] flex items-center gap-1 justify-end">
                        <Clock className="w-3 h-3" /> ETA {o.estimatedEtaMinutes} min
                      </div>
                    </div>
                  </div>

                  {o.status !== "CANCELLED" ? (
                    <div className="grid grid-cols-5 gap-2" aria-label="Order progress timeline">
                      {STEPS.map((step, idx) => {
                        const done = idx <= currentStep;
                        return (
                          <div key={step.key} className="space-y-1.5">
                            <div className={`h-1.5 rounded-full ${done ? "bg-[#e85d04]" : "bg-[#e4e2dd]"}`} />
                            <div className={`text-[10px] sm:text-[11px] font-semibold truncate ${done ? "text-[#18181b]" : "text-[#a1a1aa]"}`}>
                              {step.label}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#fef2f2] px-3 py-2 text-xs text-[#b91c1c] flex items-center gap-1.5">
                      <XCircle className="w-4 h-4 shrink-0" /> Cancelled: {o.cancelledReason ?? "Cancelled by user"}
                    </div>
                  )}

                  <div className="border-t border-[#f0ede7] pt-3 text-xs text-[#52525b] space-y-1">
                    {o.items.map((item) => (
                      <div key={item.dishId} className="flex justify-between">
                        <span>{item.quantity}× {item.name}</span>
                        <span className="font-medium text-[#18181b]">{formatInr(item.lineTotalPaise)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-[#f0ede7] pt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-[#71717a] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#15803d] shrink-0" />
                      {o.timeline[o.timeline.length - 1]?.note ?? "Order recorded"}
                    </div>
                    {cancellable && (
                      <button
                        onClick={() => void handleCancel(o.id)}
                        className="px-3 py-1.5 rounded-lg border border-[#fecaca] text-[#b91c1c] hover:bg-[#fef2f2] text-xs font-semibold"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
