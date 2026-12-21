import {
  DEFAULT_BASE_DELIVERY_FEE_PAISE,
  DEFAULT_FREE_DELIVERY_THRESHOLD_PAISE,
  DEFAULT_TAX_RATE_PERCENT,
} from "./constants.ts";

export interface PricingConfig {
  taxRatePercent: number;
  freeDeliveryThresholdPaise: number;
  baseDeliveryFeePaise: number;
}

export interface PriceBreakdown {
  subtotalPaise: number;
  taxPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  subtotalInr: number;
  taxInr: number;
  deliveryFeeInr: number;
  totalInr: number;
  currency: "INR";
  taxRatePercent: number;
  freeDeliveryApplied: boolean;
}

export function inrToPaise(inr: number): number {
  if (!Number.isFinite(inr)) {
    throw new Error(`Invalid INR amount: ${String(inr)}`);
  }
  return Math.round(inr * 100);
}

export function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatInr(paise: number): string {
  const inr = paiseToInr(paise);
  return Number.isInteger(inr) ? `₹${inr}` : `₹${inr.toFixed(2)}`;
}

export function getDefaultPricingConfig(): PricingConfig {
  const taxRatePercent = Number(process.env.TAX_RATE_PERCENT ?? DEFAULT_TAX_RATE_PERCENT);
  const freeDeliveryThresholdInr = Number(process.env.FREE_DELIVERY_THRESHOLD_INR);
  const baseDeliveryFeeInr = Number(process.env.BASE_DELIVERY_FEE_INR);
  return {
    taxRatePercent: Number.isFinite(taxRatePercent) ? taxRatePercent : DEFAULT_TAX_RATE_PERCENT,
    freeDeliveryThresholdPaise: Number.isFinite(freeDeliveryThresholdInr) && freeDeliveryThresholdInr >= 0
      ? inrToPaise(freeDeliveryThresholdInr)
      : DEFAULT_FREE_DELIVERY_THRESHOLD_PAISE,
    baseDeliveryFeePaise: Number.isFinite(baseDeliveryFeeInr) && baseDeliveryFeeInr >= 0
      ? inrToPaise(baseDeliveryFeeInr)
      : DEFAULT_BASE_DELIVERY_FEE_PAISE,
  };
}

export function calculatePriceBreakdown(
  subtotalPaise: number,
  config: PricingConfig = getDefaultPricingConfig(),
): PriceBreakdown {
  const safeSubtotal = Math.max(0, Math.round(subtotalPaise));
  if (safeSubtotal === 0) {
    return {
      subtotalPaise: 0,
      taxPaise: 0,
      deliveryFeePaise: 0,
      totalPaise: 0,
      subtotalInr: 0,
      taxInr: 0,
      deliveryFeeInr: 0,
      totalInr: 0,
      currency: "INR",
      taxRatePercent: config.taxRatePercent,
      freeDeliveryApplied: false,
    };
  }
  const taxPaise = Math.round((safeSubtotal * config.taxRatePercent) / 100);
  const freeDeliveryApplied = safeSubtotal >= config.freeDeliveryThresholdPaise;
  const deliveryFeePaise = freeDeliveryApplied ? 0 : config.baseDeliveryFeePaise;
  const totalPaise = safeSubtotal + taxPaise + deliveryFeePaise;
  return {
    subtotalPaise: safeSubtotal,
    taxPaise,
    deliveryFeePaise,
    totalPaise,
    subtotalInr: paiseToInr(safeSubtotal),
    taxInr: paiseToInr(taxPaise),
    deliveryFeeInr: paiseToInr(deliveryFeePaise),
    totalInr: paiseToInr(totalPaise),
    currency: "INR",
    taxRatePercent: config.taxRatePercent,
    freeDeliveryApplied,
  };
}
