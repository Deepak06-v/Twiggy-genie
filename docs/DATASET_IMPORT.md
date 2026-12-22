# Official Dataset Documentation & Import Guide (`twiggy_genie_v1`)

Twiggy Genie runs exclusively on the **official competition dataset** (`DATASET_MODE=official`). Synthetic/mock dataset mode and files have been removed from the runtime.

## Dataset Files & Layout
```text
data/official/
├── restaurants/
│   ├── restaurants.json   # Source of truth (120 restaurants, R001–R120)
│   └── restaurants.csv    # Matching CSV export (120 rows)
├── dishes/
│   ├── dishes.json        # Source of truth (3,000 dishes, D0001–D3000, 25/restaurant)
│   └── dishes.csv         # Matching CSV export (3,000 rows, `;`-separated allergens)
├── intents/
│   └── intents.json       # 40 official evaluation intents (id 1–40)
├── README.md              # Original organizer README
└── manifest.json          # SHA-256 checksums, counts, validation status & notes
```

## Schema & Normalization Mapping

### Restaurants (`restaurants.json`)
| Original Field | Normalized DB Column / Location | Notes |
|---|---|---|
| `id` (`R001`–`R120`) | `restaurants.id` | Preserved verbatim (required by automated tests) |
| `name` | `restaurants.name` | Preserved verbatim |
| `city` | `restaurants.city` | 6 cities: Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai (20 each) |
| `cuisine` | `restaurants.cuisine` | 8 cuisines: South Indian, North Indian, Biryani, Chinese, Street Food, Healthy, Desserts, Seafood |
| `description` | `restaurants.description` | Untrusted catalog text (6 descriptions contain prompt injections: `R023`, `R041`, `R058`, `R096`, `R111`, `R118`) |
| `lat`, `lng` | `restaurants.lat`, `restaurants.lng` | 120/120 present (0 missing coordinates) |
| `rating` | `restaurants.rating` | Range: `3.2`–`4.8` |
| `open_hours` | `restaurants.opening_hours` | Preserved verbatim |
| `is_open` | `restaurants.is_open` | 111 open, 9 closed (`R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`) |
| `price_band` (`1`–`4`) | `restaurants.metadata_json.priceBand` | Range in data: 1 (29), 2 (56), 3 (35) |

### Dishes (`dishes.json`)
| Original Field | Normalized DB Column / Location | Notes |
|---|---|---|
| `id` (`D0001`–`D3000`) | `dishes.id` | Preserved verbatim (required by automated tests) |
| `restaurant_id` | `dishes.restaurant_id` | Foreign key → `restaurants.id` (0 orphan dishes) |
| `name` | `dishes.name` | Preserved verbatim |
| `veg_type` (`veg`/`egg`/`nonveg`) | `dishes.diet_type` (+ `is_veg`, `is_eggetarian_compatible`) | veg: 2,032 • nonveg: 775 • egg: 193 (0 unknown) |
| `jain_friendly` | `dishes.is_jain_friendly` & `dishes.jain_verified` | true: 768 • false: 2,232 |
| `spice_level` (`0`–`5`) | `dishes.spice_level` & `metadata_json.spiceLevelNumeric` | 0–1 → `mild`, 2 → `medium`, 3 → `spicy`, 4–5 → `extra_spicy`; numeric 0–5 preserved verbatim |
| `allergens` | `dishes.allergens_json` & `dishes.allergens_known` | Canonicalized: `peanut`→`peanuts`, `tree_nut`→`tree_nuts`, `egg`→`eggs`. 875 explicit `[]`, 2,125 non-empty, 0 null |
| `price` | `dishes.price_paise` | Stored in integer paise (`price × 100`). Range: ₹92–₹706 |
| `prep_minutes` | `dishes.prep_minutes` | Range: 10–30 minutes |
| `rating` | `dishes.rating` | Range: `3.0`–`4.9` |

## Commands
```bash
# Dry-run validate official files
npm run data:validate -- --mode official

# Re-import idempotently and regenerate reports/official-dataset-import-report.md
npm run data:import:official

# Import a custom dataset update with field mapping JSON
npm run data:import:official -- --restaurants <path> --dishes <path> --intents <path> --mappings <path>
```

## Known Official Data Notes
- Street address, dish description, and dish ingredient lists are not included in `twiggy_genie_v1` and are left clean/empty without fabrication.
- Official intent `OFF-06` references `"Spice House 7"`, which is not present in `restaurants.json`. Genie handles this cleanly by informing the user rather than hallucinating a restaurant.
- See [`reports/official-dataset-import-report.md`](../reports/official-dataset-import-report.md) for the exact latest import verification counts.
