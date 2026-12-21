# Official Dataset Migration Guide

Twiggy Genie separates dataset files, adapters/normalization, database storage, and commerce business logic. When the official competition dataset arrives, you can switch from **synthetic mock data** to **official data** with zero changes to commerce services, MCP tools, Genie agent logic, guardrails, or frontend components.

## Step-by-Step Workflow

### Step 1: Copy official files into `data/official/`
Place the organizers' supplied files in `data/official/` (both `.json` and `.csv` are supported):
```text
data/official/
├── restaurants.json   (or restaurants.csv)
├── dishes.json        (or dishes.csv)
└── intents.json       (or intents.csv)
```

### Step 2: Validate schema & auto-detected column mappings (dry run)
```bash
npm run data:validate -- --mode official --restaurants data/official/restaurants.csv --dishes data/official/dishes.csv --intents data/official/intents.json
```
The validator prints:
- Detected format (`json` or `csv`)
- All detected column/field names
- Valid, duplicate, rejected, and warning counts (e.g., missing allergen metadata stored as `allergensKnown=false` so guardrails fail closed)

### Step 3 (Optional): Supply custom field mappings
If the official files use unexpected field names not already covered by `packages/data-adapters/`, create a mapping file (e.g. `data/official/mappings.json`):
```json
{
  "restaurants": {
    "id": "rest_code",
    "name": "outlet_name",
    "cuisine": "category",
    "city": "metro_city",
    "rating": "avg_stars",
    "isOpen": "currently_open"
  },
  "dishes": {
    "id": "item_code",
    "restaurantId": "rest_code",
    "name": "dish_title",
    "priceInr": "cost_inr",
    "foodType": "dietary_flag",
    "allergens": "allergy_notes",
    "prepTime": "cook_mins"
  }
}
```

### Step 4: Import official restaurants, dishes, and verify intents
```bash
npm run data:import:official -- \
  --restaurants data/official/restaurants.csv \
  --dishes data/official/dishes.csv \
  --intents data/official/intents.json \
  --mappings data/official/mappings.json
```
The importer is **idempotent** (`ON CONFLICT (id) DO UPDATE`), preserves restaurant-dish relationships, stores provenance (`dataset_source = 'official'`), and records a full report row in `dataset_imports`. Existing user accounts, carts, and orders are untouched.

### Step 5: Switch runtime mode to `official`
Update `.env`:
```env
DATASET_MODE=official
```
Restart the API server. In `official` mode, Twiggy Genie **never silently falls back to mock records** — if official records are missing, the API explicitly returns `DATASET_NOT_READY` (HTTP 503).

### Step 6: Run tests and official evaluations
```bash
npm test
npm run evals:official
```
Verify results in `eval-results/latest-report.md` and `eval-results/latest-results.json`.

### Step 7: Verify all MCP tools
Connect MCP Inspector or your client to `/mcp` with a fresh token from `POST /api/eval/token` and verify all 8 required tools serve official records.

## Built-In Column Alias Coverage
| Internal Field | Automatically Recognized Aliases |
|---|---|
| `restaurant.id` | `id`, `restaurant_id`, `restaurantId`, `rest_id`, `code`, `slug` |
| `restaurant.name` | `name`, `restaurant_name`, `restaurantName`, `title`, `outlet_name` |
| `dish.id` | `id`, `dish_id`, `dishId`, `item_id`, `sku` |
| `dish.restaurantId` | `restaurant_id`, `restaurantId`, `rest_id`, `outlet_id`, `vendor_id` |
| `dish.pricePaise` | `price_paise` (direct), `price_inr`, `priceInr`, `price`, `cost`, `amount_inr`, `mrp` |
| `dish.dietType` | `diet_type`, `dietType`, `food_type`, `dietary_classification`, `diet`, `is_veg` |
| `dish.allergens` | `allergens`, `allergy_information`, `allergen_info`, `allergy_info`, `contains_allergens` |
| `dish.prepMinutes` | `prep_minutes`, `prepMinutes`, `prep_time`, `preparation_time`, `cooking_time` |

## Safety Normalization Guarantees
- Allergen synonyms (`peanut`/`groundnut`/`moongphali` → `peanuts`, `milk`/`paneer`/`ghee`/`butter` → `dairy`, `wheat`/`maida`/`rava` → `gluten`, `egg`/`anda` → `eggs`, etc.).
- Missing, blank, or `"unknown"` allergen fields are stored with `allergens_known = FALSE` so allergen-restricted users fail closed.
- Dishes marked Jain-friendly are cross-checked against structured `diet_type === 'veg'` and restricted ingredient lists (onion, garlic, potato, carrot, mushroom, etc.).
