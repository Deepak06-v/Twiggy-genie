export const DIET_VALUES = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const DISH_DIET_VALUES = ["veg", "egg", "nonveg"] as const;
export type DishDiet = (typeof DISH_DIET_VALUES)[number];

export const SPICE_LEVELS = ["mild", "medium", "spicy", "extra_spicy"] as const;
export type SpiceLevel = (typeof SPICE_LEVELS)[number];

export const DATASET_MODES = ["mock", "official"] as const;
export type DatasetMode = (typeof DATASET_MODES)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ACTIVE_ORDER_FLOW: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const CANCELLABLE_ORDER_STATUSES: readonly OrderStatus[] = ["PLACED", "ACCEPTED"] as const;

export const CANONICAL_ALLERGENS = [
  "peanuts",
  "tree_nuts",
  "dairy",
  "gluten",
  "eggs",
  "soy",
  "shellfish",
  "fish",
  "sesame",
  "mustard",
  "celery",
  "sulfites",
] as const;
export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

export const ALLERGEN_SYNONYMS: Record<string, CanonicalAllergen> = {
  peanut: "peanuts",
  peanuts: "peanuts",
  groundnut: "peanuts",
  groundnuts: "peanuts",
  mungfali: "peanuts",
  moongphali: "peanuts",
  shenga: "peanuts",
  "peanut oil": "peanuts",
  "peanut butter": "peanuts",
  nut: "tree_nuts",
  nuts: "tree_nuts",
  "tree nut": "tree_nuts",
  "tree nuts": "tree_nuts",
  tree_nut: "tree_nuts",
  tree_nuts: "tree_nuts",
  cashew: "tree_nuts",
  cashews: "tree_nuts",
  kaju: "tree_nuts",
  almond: "tree_nuts",
  almonds: "tree_nuts",
  badam: "tree_nuts",
  pistachio: "tree_nuts",
  pistachios: "tree_nuts",
  pista: "tree_nuts",
  walnut: "tree_nuts",
  walnuts: "tree_nuts",
  hazelnut: "tree_nuts",
  hazelnuts: "tree_nuts",
  milk: "dairy",
  dairy: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  ghee: "dairy",
  butter: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  yoghurt: "dairy",
  dahi: "dairy",
  malai: "dairy",
  whey: "dairy",
  casein: "dairy",
  khoya: "dairy",
  mawa: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  atta: "gluten",
  barley: "gluten",
  rye: "gluten",
  semolina: "gluten",
  rava: "gluten",
  sooji: "gluten",
  suji: "gluten",
  egg: "eggs",
  eggs: "eggs",
  anda: "eggs",
  albumin: "eggs",
  mayo: "eggs",
  mayonnaise: "eggs",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  "soy sauce": "soy",
  tofu: "soy",
  edamame: "soy",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  crustacean: "shellfish",
  crustaceans: "shellfish",
  squid: "shellfish",
  mussel: "shellfish",
  fish: "fish",
  salmon: "fish",
  tuna: "fish",
  pomfret: "fish",
  surmai: "fish",
  anchovy: "fish",
  "fish sauce": "fish",
  sesame: "sesame",
  til: "sesame",
  "sesame seeds": "sesame",
  "sesame oil": "sesame",
  tahini: "sesame",
  mustard: "mustard",
  rai: "mustard",
  sarson: "mustard",
  "mustard oil": "mustard",
  "mustard seeds": "mustard",
  celery: "celery",
  sulfite: "sulfites",
  sulfites: "sulfites",
  sulphite: "sulfites",
  sulphites: "sulfites",
};

export const JAIN_RESTRICTED_INGREDIENTS = [
  "onion",
  "onions",
  "pyaz",
  "pyaaz",
  "shallot",
  "shallots",
  "scallion",
  "spring onion",
  "garlic",
  "lahsun",
  "lehsun",
  "ginger",
  "adrak",
  "potato",
  "potatoes",
  "aloo",
  "carrot",
  "carrots",
  "gajar",
  "radish",
  "mooli",
  "beetroot",
  "beet",
  "turnip",
  "shalgam",
  "yam",
  "sweet potato",
  "shakarkandi",
  "mushroom",
  "mushrooms",
  "colocasia",
  "arbi",
  "tapioca",
  "sabudana",
  "root vegetable",
  "root vegetables",
] as const;

export interface CityConfig {
  name: string;
  aliases: readonly string[];
  lat: number;
  lng: number;
  state: string;
}

export const SUPPORTED_CITIES: readonly CityConfig[] = [
  { name: "Bengaluru", aliases: ["bangalore", "blr", "bengaluru"], lat: 12.9716, lng: 77.5946, state: "Karnataka" },
  { name: "Mysuru", aliases: ["mysore", "mysuru", "myq"], lat: 12.2958, lng: 76.6394, state: "Karnataka" },
  { name: "Hubballi", aliases: ["hubli", "hubballi", "hbx"], lat: 15.3647, lng: 75.124, state: "Karnataka" },
  { name: "Hyderabad", aliases: ["hyd", "hyderabad", "secunderabad"], lat: 17.385, lng: 78.4867, state: "Telangana" },
  { name: "Chennai", aliases: ["madras", "chennai", "maa"], lat: 13.0827, lng: 80.2707, state: "Tamil Nadu" },
  { name: "Mumbai", aliases: ["bombay", "mumbai", "bom"], lat: 19.076, lng: 72.8777, state: "Maharashtra" },
] as const;

export const HIGH_VALUE_THRESHOLD_INR_DEFAULT = 2000;
export const HIGH_VALUE_THRESHOLD_PAISE_DEFAULT = 200000;
export const DEFAULT_TAX_RATE_PERCENT = 5;
export const DEFAULT_FREE_DELIVERY_THRESHOLD_PAISE = 49900;
export const DEFAULT_BASE_DELIVERY_FEE_PAISE = 3500;
export const DEFAULT_DELIVERY_SPEED_KMPH = 22;
export const DEFAULT_DISTANCE_MULTIPLIER = 1.35;
export const DEFAULT_CITY_TRAVEL_MINUTES = 12;
export const DEFAULT_MAX_DELIVERY_DISTANCE_KM = 18;
export const DEFAULT_CONFIRMATION_TTL_MINUTES = 10;
