"use client";

import {
  UtensilsCrossed,
  Soup,
  Flame,
  Salad,
  CakeSlice,
  Fish,
  Cookie,
  ChefHat,
} from "lucide-react";

const CUISINE_THEMES: Record<string, { bg: string; iconColor: string; icon: typeof UtensilsCrossed; tag: string }> = {
  "south indian": { bg: "bg-[#fef3c7]", iconColor: "text-[#b45309]", icon: UtensilsCrossed, tag: "South Indian" },
  "north indian": { bg: "bg-[#ffedd5]", iconColor: "text-[#c2410c]", icon: ChefHat, tag: "North Indian" },
  biryani: { bg: "bg-[#fee2e2]", iconColor: "text-[#b91c1c]", icon: Flame, tag: "Biryani" },
  chinese: { bg: "bg-[#fef2f2]", iconColor: "text-[#991b1b]", icon: Soup, tag: "Chinese" },
  "street food": { bg: "bg-[#fef9c3]", iconColor: "text-[#a16207]", icon: Cookie, tag: "Street Food" },
  healthy: { bg: "bg-[#dcfce7]", iconColor: "text-[#15803d]", icon: Salad, tag: "Healthy" },
  desserts: { bg: "bg-[#fce7f3]", iconColor: "text-[#be185d]", icon: CakeSlice, tag: "Desserts" },
  seafood: { bg: "bg-[#dbeafe]", iconColor: "text-[#1d4ed8]", icon: Fish, tag: "Seafood" },
};

export function CuisineVisual({
  cuisine,
  compact = false,
  className = "",
}: {
  cuisine: string;
  compact?: boolean;
  className?: string;
}) {
  const key = cuisine.split(",")[0]?.trim().toLowerCase() ?? "";
  const theme = CUISINE_THEMES[key] ?? {
    bg: "bg-[#f4f1ec]",
    iconColor: "text-[#52525b]",
    icon: UtensilsCrossed,
    tag: cuisine,
  };
  const Icon = theme.icon;

  return (
    <div
      className={`${theme.bg} flex items-center justify-center shrink-0 select-none ${
        compact ? "w-11 h-11 rounded-xl" : "w-full h-24 rounded-xl"
      } ${className}`}
      aria-hidden="true"
    >
      <Icon className={`${theme.iconColor} ${compact ? "w-5 h-5" : "w-8 h-8"} opacity-85`} />
    </div>
  );
}
