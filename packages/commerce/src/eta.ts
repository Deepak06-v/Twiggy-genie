import {
  DEFAULT_CITY_TRAVEL_MINUTES,
  DEFAULT_DELIVERY_SPEED_KMPH,
  DEFAULT_DISTANCE_MULTIPLIER,
  DEFAULT_MAX_DELIVERY_DISTANCE_KM,
  type EtaEstimate,
} from "@twiggy/shared";

const EARTH_RADIUS_KM = 6371;

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export interface EtaConfig {
  speedKmph: number;
  distanceMultiplier: number;
  cityFallbackTravelMinutes: number;
  maxDeliveryDistanceKm: number;
}

export function getEtaConfig(): EtaConfig {
  const speed = Number(process.env.DELIVERY_SPEED_KMPH);
  const mult = Number(process.env.DELIVERY_DISTANCE_MULTIPLIER);
  const fallback = Number(process.env.DEFAULT_BASE_CITY_TRAVEL_MINUTES);
  const maxDist = Number(process.env.MAX_DELIVERY_DISTANCE_KM);
  return {
    speedKmph: Number.isFinite(speed) && speed > 0 ? speed : DEFAULT_DELIVERY_SPEED_KMPH,
    distanceMultiplier: Number.isFinite(mult) && mult >= 1 ? mult : DEFAULT_DISTANCE_MULTIPLIER,
    cityFallbackTravelMinutes: Number.isFinite(fallback) && fallback > 0 ? fallback : DEFAULT_CITY_TRAVEL_MINUTES,
    maxDeliveryDistanceKm: Number.isFinite(maxDist) && maxDist > 0 ? maxDist : DEFAULT_MAX_DELIVERY_DISTANCE_KM,
  };
}

export function calculateDeliveryEta(
  prepMinutes: number,
  userLat: number | null,
  userLng: number | null,
  restLat: number | null,
  restLng: number | null,
  config: EtaConfig = getEtaConfig(),
): EtaEstimate {
  const safePrep = Math.max(1, Math.round(prepMinutes));

  if (
    userLat !== null &&
    userLng !== null &&
    restLat !== null &&
    restLng !== null &&
    Number.isFinite(userLat) &&
    Number.isFinite(userLng) &&
    Number.isFinite(restLat) &&
    Number.isFinite(restLng)
  ) {
    const straightKm = haversineDistanceKm(userLat, userLng, restLat, restLng);
    const roadKm = straightKm * config.distanceMultiplier;
    const travelMinutes = Math.max(4, Math.ceil((roadKm / config.speedKmph) * 60));
    return {
      prepMinutes: safePrep,
      travelMinutes,
      totalMinutes: safePrep + travelMinutes,
      distanceKm: Math.round(straightKm * 100) / 100,
      roadDistanceKm: Math.round(roadKm * 100) / 100,
      estimationMethod: "haversine_road_adjusted",
    };
  }

  // City-level fallback when exact coordinates are absent
  const travelMinutes = Math.round(config.cityFallbackTravelMinutes);
  return {
    prepMinutes: safePrep,
    travelMinutes,
    totalMinutes: safePrep + travelMinutes,
    distanceKm: null,
    roadDistanceKm: null,
    estimationMethod: "city_level_fallback",
  };
}
