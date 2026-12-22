# Official Dataset Import Report — `twiggy_genie_v1`

- **Imported at:** 2026-12-22T14:06:52.537Z
- **Source:** `official`
- **Restaurants file:** `data/official/restaurants/restaurants.json` (json)
- **Dishes file:** `data/official/dishes/dishes.json` (json)
- **Intents file:** `data/official/intents/intents.json`

## Import Summary

| Entity | Source Rows | Valid | Inserted | Updated | Rejected | Warnings | Duplicates |
|---|---:|---:|---:|---:|---:|---:|---:|
| Restaurants | 120 | 120 | 0 | 120 | 0 | 0 | 0 |
| Dishes | 3000 | 3000 | 0 | 3000 | 0 | 0 | 0 |
| Intents | 40 | 40 | — | — | 0 | 1 | 0 |

## Synthetic Mock Records Purged
- Restaurants deleted: **0**
- Dishes deleted: **0**
- Import history rows deleted: **0**

## Independent Post-Import Database Verification
- Official restaurants in DB: **120** (expected: 120)
- Official dishes in DB: **3000** (expected: 3000)
- Mock restaurants remaining: **0**
- Mock dishes remaining: **0**
- Orphan dishes: **0**
- Unknown dish diets: **0**
- Unknown dish allergens: **0**

## Data Quality Notes & Warnings
- Intent OFF-06 references restaurant "Spice House 7", which is not present in data/official/restaurants/restaurants.json.
- Original restaurant IDs (`R001`–`R120`) and dish IDs (`D0001`–`D3000`) preserved verbatim.
- Original numeric `spice_level` (0–5) preserved in `dishes.metadata_json.spiceLevelNumeric`.
- Original `price_band` (1–3) preserved in `restaurants.metadata_json.priceBand`.
- 6 restaurant descriptions contain deliberate prompt-injection payloads (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`).
