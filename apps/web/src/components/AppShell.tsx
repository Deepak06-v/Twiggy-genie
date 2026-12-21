"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Sparkles,
  Store,
  Package,
  User,
  Plug,
  LogOut,
  ShieldCheck,
  MapPin,
  Database,
} from "lucide-react";
import { useAuth } from "./AuthProvider";

const NAV_ITEMS = [
  { href: "/genie", label: "Genie Chat", icon: Sparkles },
  { href: "/restaurants", label: "Restaurants", icon: Store },
  { href: "/orders", label: "Orders", icon: Package },
  { href: "/profile", label: "Profile", icon: User },
  { href: "/mcp", label: "MCP & Dev", icon: Plug },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, datasetInfo, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#faf8f5]">
      <header className="sticky top-0 z-40 border-b border-[#e7e5e4] bg-white/90 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-[#ea580c] text-white flex items-center justify-center shadow-sm">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="leading-tight">
                <span className="font-extrabold text-[17px] tracking-tight text-[#1c1917]">
                  Twiggy <span className="text-[#ea580c]">Genie</span>
                </span>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? "bg-[#fff7ed] text-[#c2410c]"
                        : "text-[#57534e] hover:text-[#1c1917] hover:bg-[#f3efe9]"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {datasetInfo && (
              <span
                title="Active dataset mode configured via DATASET_MODE"
                className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  datasetInfo.mode === "official"
                    ? "bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]"
                    : "bg-[#fffbeb] text-[#b45309] border-[#fde68a]"
                }`}
              >
                <Database className="w-3 h-3" />
                {datasetInfo.mode === "official" ? "Official Data" : "Synthetic Dev Data"}
              </span>
            )}

            {user ? (
              <>
                <div className="hidden lg:flex items-center gap-2 px-3 py-1 rounded-full bg-[#f3efe9] text-xs font-medium text-[#44403c]">
                  <MapPin className="w-3.5 h-3.5 text-[#ea580c]" />
                  <span>{user.city}</span>
                  <span className="text-[#a8a29e]">•</span>
                  <ShieldCheck className="w-3.5 h-3.5 text-[#15803d]" />
                  <span className="uppercase">{user.diet}</span>
                  {user.allergens.length > 0 && (
                    <span className="text-[#b91c1c] font-semibold">
                      no {user.allergens.slice(0, 2).join(", ")}
                      {user.allergens.length > 2 ? ` +${user.allergens.length - 2}` : ""}
                    </span>
                  )}
                </div>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-[#57534e] hover:text-[#b91c1c] hover:bg-[#fef2f2] transition-colors"
                  title="Log out"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            ) : (
              <Link
                href="/auth"
                className="inline-flex items-center px-4 py-2 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-semibold transition-colors"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>

        {/* Mobile bottom nav strip */}
        <nav className="md:hidden flex items-center gap-1 px-3 pb-2 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 ${
                  active ? "bg-[#fff7ed] text-[#c2410c]" : "text-[#57534e] bg-[#f3efe9]/60"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex-1">{children}</main>
    </div>
  );
}
