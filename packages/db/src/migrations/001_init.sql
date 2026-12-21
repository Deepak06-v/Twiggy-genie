-- Twiggy Genie PostgreSQL Schema (Migration 001)
-- Compatible with PostgreSQL 15+ (Neon, Supabase, Render, Docker) AND embedded PGlite.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  diet TEXT NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_budget_paise INTEGER NOT NULL CHECK (default_budget_paise > 0),
  is_eval_user BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_city ON users (LOWER(city));

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_type TEXT NOT NULL CHECK (token_type IN ('session', 'eval_bearer', 'api_bearer')),
  label TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_id ON auth_tokens (user_id);

CREATE TABLE IF NOT EXISTS dataset_imports (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('mock', 'official')),
  restaurants_path TEXT,
  dishes_path TEXT,
  intents_path TEXT,
  restaurants_inserted INTEGER NOT NULL DEFAULT 0,
  restaurants_updated INTEGER NOT NULL DEFAULT 0,
  dishes_inserted INTEGER NOT NULL DEFAULT 0,
  dishes_updated INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cuisine TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  rating DOUBLE PRECISION NOT NULL DEFAULT 4.0 CHECK (rating >= 0 AND rating <= 5),
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  opening_hours TEXT,
  is_delivery_available BOOLEAN NOT NULL DEFAULT TRUE,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  dataset_source TEXT NOT NULL DEFAULT 'mock' CHECK (dataset_source IN ('mock', 'official')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_restaurants_city_open ON restaurants (LOWER(city), is_open);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants (LOWER(cuisine));
CREATE INDEX IF NOT EXISTS idx_restaurants_source ON restaurants (dataset_source);

CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cuisine TEXT,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  diet_type TEXT CHECK (diet_type IN ('veg', 'egg', 'nonveg')),
  is_veg BOOLEAN,
  is_jain_friendly BOOLEAN NOT NULL DEFAULT FALSE,
  jain_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_eggetarian_compatible BOOLEAN,
  spice_level TEXT NOT NULL DEFAULT 'medium' CHECK (spice_level IN ('mild', 'medium', 'spicy', 'extra_spicy')),
  allergens_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  allergens_known BOOLEAN NOT NULL DEFAULT FALSE,
  ingredients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  prep_minutes INTEGER NOT NULL DEFAULT 20 CHECK (prep_minutes > 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  rating DOUBLE PRECISION CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  dataset_source TEXT NOT NULL DEFAULT 'mock' CHECK (dataset_source IN ('mock', 'official')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_id ON dishes (restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes (price_paise);
CREATE INDEX IF NOT EXISTS idx_dishes_diet ON dishes (diet_type, is_jain_friendly);
CREATE INDEX IF NOT EXISTS idx_dishes_source ON dishes (dataset_source);

CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'converted', 'abandoned')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cart_items (
  id TEXT PRIMARY KEY,
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cart_id, dish_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON cart_items (cart_id);

CREATE TABLE IF NOT EXISTS order_confirmations (
  id TEXT PRIMARY KEY,
  confirmation_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  cart_version INTEGER NOT NULL,
  snapshot_hash TEXT NOT NULL,
  snapshot_json JSONB NOT NULL,
  subtotal_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  delivery_fee_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  budget_limit_paise INTEGER,
  requires_high_value_approval BOOLEAN NOT NULL DEFAULT FALSE,
  high_value_approval_hash TEXT,
  high_value_approved_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_confirmations_user_id ON order_confirmations (user_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  restaurant_name TEXT NOT NULL,
  confirmation_id TEXT UNIQUE REFERENCES order_confirmations(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  delivery_address TEXT NOT NULL,
  city TEXT NOT NULL,
  items_json JSONB NOT NULL,
  subtotal_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  delivery_fee_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  estimated_eta_minutes INTEGER NOT NULL,
  high_value_approved BOOLEAN NOT NULL DEFAULT FALSE,
  cancelled_reason TEXT,
  next_transition_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_simulator ON orders (status, next_transition_at);

CREATE TABLE IF NOT EXISTS order_status_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  source TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON order_status_history (order_id, created_at ASC);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Genie Chat',
  pending_confirmation_id TEXT,
  last_restaurant_id TEXT,
  last_dish_id TEXT,
  context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  tool_traces_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages (session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  favorite_restaurants_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  favorite_dishes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_cuisines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_spice_level TEXT,
  total_orders INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evaluation_runs (
  id TEXT PRIMARY KEY,
  dataset_mode TEXT NOT NULL CHECK (dataset_mode IN ('mock', 'official')),
  engine TEXT NOT NULL,
  model TEXT NOT NULL,
  total_intents INTEGER NOT NULL,
  passed_intents INTEGER NOT NULL,
  task_success_rate DOUBLE PRECISION NOT NULL,
  avg_tool_calls DOUBLE PRECISION NOT NULL,
  avg_latency_ms DOUBLE PRECISION NOT NULL,
  total_input_tokens INTEGER,
  total_output_tokens INTEGER,
  estimated_cost_inr DOUBLE PRECISION,
  violations_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evaluation_results (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES evaluation_runs(id) ON DELETE CASCADE,
  intent_id TEXT NOT NULL,
  category TEXT NOT NULL,
  passed BOOLEAN NOT NULL,
  tool_calls INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  violations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_reason TEXT,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eval_results_run ON evaluation_results (run_id);
