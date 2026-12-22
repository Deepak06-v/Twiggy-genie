# Data Directory

- `official/`: Official competition dataset (`twiggy_genie_v1`) — untouched source files copied from the organizer package.
  - `restaurants/restaurants.json` & `restaurants.csv` (120 restaurants: `R001`–`R120` across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai)
  - `dishes/dishes.json` & `dishes.csv` (3,000 dishes: `D0001`–`D3000`, 25 per restaurant)
  - `intents/intents.json` (40 official sample user requests with expected outcomes)
  - `manifest.json` (SHA-256 checksums, counts, schema notes, validation status)
  - `README.md` (original organizer README)

See [`../docs/DATASET_IMPORT.md`](../docs/DATASET_IMPORT.md) for validation, import, and update instructions.
