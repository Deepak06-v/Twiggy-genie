"use client";

import { Flame } from "lucide-react";

/**
 * Accessible Indian food classification symbol (dot-in-square + explicit text label)
 * so safety is never conveyed by color alone.
 */
export function DietBadge({ dietType, size = "sm" }: { dietType: string | null; size?: "xs" | "sm" }) {
  const normalized = (dietType ?? "unknown").toLowerCase();
  const isVeg = normalized === "veg";
  const isEgg = normalized === "egg";
  const isNonVeg = normalized === "nonveg";

  const borderColor = isVeg
    ? "border-[#15803d]"
    : isEgg
      ? "border-[#b45309]"
      : isNonVeg
        ? "border-[#b91c1c]"
        : "border-[#71717a]";
  const dotColor = isVeg
    ? "bg-[#15803d]"
    : isEgg
      ? "bg-[#b45309]"
      : isNonVeg
        ? "bg-[#b91c1c]"
        : "bg-[#71717a]";
  const textColor = isVeg
    ? "text-[#15803d]"
    : isEgg
      ? "text-[#b45309]"
      : isNonVeg
        ? "text-[#b91c1c]"
        : "text-[#52525b]";
  const label = isVeg ? "VEG" : isEgg ? "EGG" : isNonVeg ? "NON-VEG" : "UNKNOWN";

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-semibold tracking-wide ${
        size === "xs" ? "text-[10px]" : "text-[11px]"
      } ${textColor}`}
      aria-label={`Diet type: ${label}`}
    >
      <span className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border-[1.5px] ${borderColor} shrink-0`}>
        <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      </span>
      <span>{label}</span>
    </span>
  );
}

export function JainBadge() {
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#ecfdf5] border border-[#a7f3d0] text-[#047857] text-[10px] font-bold tracking-wide"
      aria-label="Jain friendly verified"
    >
      JAIN
    </span>
  );
}

export function SpiceIndicator({
  spiceLevel,
  spiceRating,
}: {
  spiceLevel: string;
  spiceRating?: number | null;
}) {
  const count =
    spiceRating !== null && spiceRating !== undefined
      ? spiceRating
      : spiceLevel === "extra_spicy"
        ? 5
        : spiceLevel === "spicy"
          ? 4
          : spiceLevel === "medium"
            ? 2
            : 1;

  const label = count === 0 ? "No spice" : count <= 1 ? "Mild" : count <= 2 ? "Medium" : count <= 4 ? "Spicy" : "Fiery";
  const color = count >= 4 ? "text-[#dc2626]" : count >= 2 ? "text-[#d97706]" : "text-[#71717a]";

  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${color}`}
      title={`Spice level ${count}/5 (${label})`}
      aria-label={`Spice level ${count} out of 5, ${label}`}
    >
      <Flame className="w-3 h-3" />
      <span>{label}</span>
      {spiceRating !== null && spiceRating !== undefined && (
        <span className="text-[10px] text-[#71717a] ml-0.5">({spiceRating}/5)</span>
      )}
    </span>
  );
}
