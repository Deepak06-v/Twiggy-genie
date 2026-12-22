"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Sparkles,
  Store,
  Package,
  User,
  Plug,
  LogOut,
  Menu,
  X,
  MapPin,
  ShieldCheck,
  Database,
  Plus,
} from "lucide-react";
import { useAuth } from "./AuthProvider";

const NAV_ITEMS = [
  { href: "/genie", label: "Genie Chat", icon: Sparkles },
  { href: "/restaurants", label: "Restaurants", icon: Store },
  { href: "/orders", label: "My Orders", icon: Package },
  { href: "/profile", label: "Profile", icon: User },
  { href: "/mcp", label: "MCP & Dev", icon: Plug },
];

export function AppShell({
  children,
  fullHeight = false,
}: {
  children: React.ReactNode;
  fullHeight?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, datasetInfo, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  // Landing page uses a clean top bar without a sidebar
  if (pathname === "/") {
    return (
      <div className="min-h-screen flex flex-col bg-[#faf9f6]">
        <header className="sticky top-0 z-40 border-b border-[#e4e2dd] bg-white/95 backdrop-blur-sm">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#e85d04] text-white flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <span className="font-extrabold text-[18px] tracking-tight text-[#18181b]">
                Twiggy <span className="text-[#e85d04]">Genie</span>
              </span>
            </Link>
            <div className="flex items-center gap-3">
              <Link href="/restaurants" className="hidden sm:inline-flex text-sm font-medium text-[#52525b] hover:text-[#18181b]">
                Restaurants
              </Link>
              <Link href="/mcp" className="hidden sm:inline-flex text-sm font-medium text-[#52525b] hover:text-[#18181b]">
                MCP Docs
              </Link>
              {user ? (
                <Link
                  href="/genie"
                  className="inline-flex items-center px-4 py-2 rounded-lg bg-[#e85d04] hover:bg-[#c2410c] text-white text-sm font-semibold transition-colors"
                >
                  Open Genie
                </Link>
              ) : (
                <Link
                  href="/auth"
                  className="inline-flex items-center px-4 py-2 rounded-lg bg-[#18181b] hover:bg-[#27272a] text-white text-sm font-semibold transition-colors"
                >
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>
        <main className="flex-1">{children}</main>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#e4e2dd]">
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#f0ede7]">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setDrawerOpen(false)}>
          <div className="w-8 h-8 rounded-lg bg-[#e85d04] text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="font-extrabold text-[16px] tracking-tight text-[#18181b]">
            Twiggy <span className="text-[#e85d04]">Genie</span>
          </span>
        </Link>
        <button
          className="lg:hidden p-1.5 rounded-lg text-[#52525b] hover:bg-[#f4f1ec]"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-3">
        <Link
          href="/genie?new=1"
          onClick={() => setDrawerOpen(false)}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#e85d04] hover:bg-[#c2410c] text-white text-sm font-semibold transition-colors shadow-xs"
        >
          <Plus className="w-4 h-4" />
          New Order Chat
        </Link>
      </div>

      <nav className="flex-1 px-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setDrawerOpen(false)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                active
                  ? "bg-[#fff7ed] text-[#c2410c] font-semibold"
                  : "text-[#52525b] hover:text-[#18181b] hover:bg-[#f4f1ec]"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#f0ede7] space-y-2.5">
        {datasetInfo && (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#f0fdf4] border border-[#bbf7d0] text-[11px] font-medium text-[#15803d]">
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Official v1 • {datasetInfo.restaurantCount} places</span>
          </div>
        )}

        {user ? (
          <div className="rounded-xl bg-[#faf9f6] border border-[#e4e2dd] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#18181b] truncate">{user.name}</div>
                <div className="text-[11px] text-[#71717a] flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 text-[#e85d04] shrink-0" />
                  {user.city}
                </div>
              </div>
              <button
                onClick={handleLogout}
                className="p-1.5 rounded-lg text-[#71717a] hover:text-[#b91c1c] hover:bg-[#fef2f2] transition-colors"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#f0fdf4] text-[#15803d] font-bold uppercase">
                <ShieldCheck className="w-2.5 h-2.5" /> {user.diet}
              </span>
              {user.allergens.map((a) => (
                <span key={a} className="px-1.5 py-0.5 rounded bg-[#fef2f2] text-[#b91c1c] font-semibold">
                  no {a.replace("_", " ")}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <Link
            href="/auth"
            className="w-full inline-flex items-center justify-center py-2 rounded-xl bg-[#18181b] text-white text-sm font-semibold hover:bg-[#27272a]"
          >
            Sign in
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className={`min-h-screen flex bg-[#faf9f6] ${fullHeight ? "lg:h-screen lg:overflow-hidden" : ""}`}>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/30" onClick={() => setDrawerOpen(false)} />
          <div className="relative w-64 max-w-[82vw] h-full shadow-xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Mobile Top Header */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-white border-b border-[#e4e2dd]">
          <button
            onClick={() => setDrawerOpen(true)}
            className="p-2 -ml-2 rounded-lg text-[#18181b] hover:bg-[#f4f1ec]"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Link href="/" className="font-extrabold text-[15px] tracking-tight text-[#18181b]">
            Twiggy <span className="text-[#e85d04]">Genie</span>
          </Link>
          <div className="text-[11px] font-semibold text-[#52525b] flex items-center gap-1">
            {user ? (
              <>
                <MapPin className="w-3 h-3 text-[#e85d04]" />
                {user.city}
              </>
            ) : (
              <Link href="/auth" className="text-[#e85d04] font-bold">Sign in</Link>
            )}
          </div>
        </header>

        <main className={`flex-1 min-w-0 ${fullHeight ? "lg:overflow-hidden flex flex-col" : ""}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
