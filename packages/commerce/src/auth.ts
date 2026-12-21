import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { TwiggyDatabase } from "@twiggy/db";
import {
  findCityConfig,
  inrToPaise,
  normalizeCity,
  normalizeDiet,
  normalizeUserAllergens,
  paiseToInr,
  TwiggyError,
  type Diet,
  type PublicUser,
} from "@twiggy/shared";

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens_json: string[] | string;
  default_budget_paise: number;
  is_eval_user: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface AuthContext {
  user: PublicUser;
  tokenHash: string;
  tokenType: "session" | "eval_bearer" | "api_bearer";
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateSecureToken(prefix = "twg"): string {
  return `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString("hex")}`;
}

function toPublicUser(row: UserRow): PublicUser {
  const allergens = Array.isArray(row.allergens_json)
    ? row.allergens_json
    : typeof row.allergens_json === "string"
      ? (JSON.parse(row.allergens_json) as string[])
      : [];
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet,
    allergens: normalizeUserAllergens(allergens),
    defaultBudgetInr: paiseToInr(row.default_budget_paise),
    isEvalUser: Boolean(row.is_eval_user),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function getSessionTtlHours(): number {
  const val = Number(process.env.SESSION_TTL_HOURS);
  return Number.isFinite(val) && val > 0 ? val : 168;
}

async function issueToken(
  db: TwiggyDatabase,
  userId: string,
  tokenType: "session" | "eval_bearer" | "api_bearer",
  label?: string,
  ttlHours = getSessionTtlHours(),
): Promise<{ token: string; expiresAt: string }> {
  const prefix = tokenType === "eval_bearer" ? "twg_eval" : tokenType === "api_bearer" ? "twg_api" : "twg_sess";
  const token = generateSecureToken(prefix);
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
  await db.query(
    `INSERT INTO auth_tokens (token_hash, user_id, token_type, label, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [tokenHash, userId, tokenType, label ?? null, expiresAt.toISOString()],
  );
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function signupUser(
  db: TwiggyDatabase,
  input: {
    name: string;
    email: string;
    password: string;
    address: string;
    city: string;
    lat?: number;
    lng?: number;
    diet: Diet;
    allergens: string[];
    defaultBudgetInr: number;
  },
): Promise<{ user: PublicUser; token: string; expiresAt: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await db.query<{ id: string }>("SELECT id FROM users WHERE LOWER(email) = $1", [email]);
  if (existing.rows.length > 0) {
    throw new TwiggyError("CONFLICT", "An account with this email already exists.", 409);
  }

  const city = normalizeCity(input.city);
  const cityCfg = findCityConfig(city);
  const lat = input.lat ?? cityCfg?.lat ?? null;
  const lng = input.lng ?? cityCfg?.lng ?? null;
  const diet = normalizeDiet(input.diet) ?? "veg";
  const allergens = normalizeUserAllergens(input.allergens);
  const passwordHash = await bcrypt.hash(input.password, 10);
  const id = generateId("usr");

  const res = await db.query<UserRow>(
    `INSERT INTO users (id, name, email, password_hash, address, city, lat, lng, diet, allergens_json, default_budget_paise, is_eval_user)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, FALSE)
     RETURNING *`,
    [
      id,
      input.name.trim(),
      email,
      passwordHash,
      input.address.trim(),
      city,
      lat,
      lng,
      diet,
      JSON.stringify(allergens),
      inrToPaise(input.defaultBudgetInr),
    ],
  );
  const row = res.rows[0]!;
  const issued = await issueToken(db, row.id, "session", "web-signup");
  return { user: toPublicUser(row), token: issued.token, expiresAt: issued.expiresAt };
}

export async function loginUser(
  db: TwiggyDatabase,
  emailRaw: string,
  password: string,
): Promise<{ user: PublicUser; token: string; expiresAt: string }> {
  const email = emailRaw.trim().toLowerCase();
  const res = await db.query<UserRow>("SELECT * FROM users WHERE LOWER(email) = $1", [email]);
  const row = res.rows[0];
  if (!row) {
    throw new TwiggyError("UNAUTHORIZED", "Invalid email or password.", 401);
  }
  const match = await bcrypt.compare(password, row.password_hash);
  if (!match) {
    throw new TwiggyError("UNAUTHORIZED", "Invalid email or password.", 401);
  }
  const issued = await issueToken(db, row.id, "session", "web-login");
  return { user: toPublicUser(row), token: issued.token, expiresAt: issued.expiresAt };
}

export async function revokeToken(db: TwiggyDatabase, rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db.query("UPDATE auth_tokens SET revoked_at = NOW() WHERE token_hash = $1", [tokenHash]);
}

export async function createEvalUserAndToken(
  db: TwiggyDatabase,
  input: {
    diet: Diet;
    allergens: string[];
    city: string;
    budget: number;
    name?: string;
    address?: string;
    lat?: number;
    lng?: number;
  },
): Promise<{ token: string; user: PublicUser }> {
  const id = generateId("eval_usr");
  const email = `${id}@eval.twiggy.local`;
  const randomPassword = crypto.randomBytes(32).toString("hex");
  const passwordHash = await bcrypt.hash(randomPassword, 10);
  const city = normalizeCity(input.city);
  const cityCfg = findCityConfig(city);
  const lat = input.lat ?? cityCfg?.lat ?? null;
  const lng = input.lng ?? cityCfg?.lng ?? null;
  const allergens = normalizeUserAllergens(input.allergens);
  const diet = normalizeDiet(input.diet);
  if (!diet) {
    throw new TwiggyError("VALIDATION_ERROR", `Unsupported diet value: ${String(input.diet)}`, 400);
  }

  const res = await db.query<UserRow>(
    `INSERT INTO users (id, name, email, password_hash, address, city, lat, lng, diet, allergens_json, default_budget_paise, is_eval_user)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, TRUE)
     RETURNING *`,
    [
      id,
      input.name?.trim() || `Eval User (${diet})`,
      email,
      passwordHash,
      input.address?.trim() || `${city} Central`,
      city,
      lat,
      lng,
      diet,
      JSON.stringify(allergens),
      inrToPaise(input.budget),
    ],
  );
  const row = res.rows[0]!;
  // Eval tokens remain valid for 24 hours so automated grading suites can run smoothly
  const issued = await issueToken(db, row.id, "eval_bearer", "eval-harness", 24);
  return { token: issued.token, user: toPublicUser(row) };
}

export async function createUserApiToken(
  db: TwiggyDatabase,
  userId: string,
  label = "mcp-client",
): Promise<{ token: string; expiresAt: string }> {
  return issueToken(db, userId, "api_bearer", label, 24 * 30);
}

export async function authenticateBearerToken(db: TwiggyDatabase, rawToken: string): Promise<AuthContext> {
  if (!rawToken || !rawToken.trim()) {
    throw new TwiggyError("UNAUTHORIZED", "Missing bearer token.", 401);
  }
  const tokenHash = hashToken(rawToken.trim());
  const res = await db.query<
    UserRow & {
      token_type: "session" | "eval_bearer" | "api_bearer";
      expires_at: Date | string;
      revoked_at: Date | string | null;
    }
  >(
    `SELECT u.*, t.token_type, t.expires_at, t.revoked_at
     FROM auth_tokens t
     INNER JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1`,
    [tokenHash],
  );
  const row = res.rows[0];
  if (!row) {
    throw new TwiggyError("UNAUTHORIZED", "Invalid bearer token.", 401);
  }
  if (row.revoked_at) {
    throw new TwiggyError("UNAUTHORIZED", "Bearer token has been revoked.", 401);
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    throw new TwiggyError("UNAUTHORIZED", "Bearer token has expired.", 401);
  }

  // Update last_used_at asynchronously (non-blocking)
  void db.query("UPDATE auth_tokens SET last_used_at = NOW() WHERE token_hash = $1", [tokenHash]).catch(() => {});

  return {
    user: toPublicUser(row),
    tokenHash,
    tokenType: row.token_type,
  };
}

export async function getUserById(db: TwiggyDatabase, userId: string): Promise<PublicUser> {
  const res = await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [userId]);
  const row = res.rows[0];
  if (!row) {
    throw new TwiggyError("NOT_FOUND", "User not found.", 404);
  }
  return toPublicUser(row);
}

export async function updateUserProfile(
  db: TwiggyDatabase,
  userId: string,
  patch: {
    name?: string;
    address?: string;
    city?: string;
    lat?: number | null;
    lng?: number | null;
    diet?: Diet;
    allergens?: string[];
    defaultBudgetInr?: number;
  },
): Promise<PublicUser> {
  const current = await getUserById(db, userId);
  const nextCity = patch.city ? normalizeCity(patch.city) : current.city;
  const cityChanged = nextCity.toLowerCase() !== current.city.toLowerCase();
  const cityCfg = findCityConfig(nextCity);

  const nextLat = patch.lat !== undefined ? patch.lat : cityChanged ? (cityCfg?.lat ?? null) : current.lat;
  const nextLng = patch.lng !== undefined ? patch.lng : cityChanged ? (cityCfg?.lng ?? null) : current.lng;
  const nextDiet = patch.diet ?? current.diet;
  const nextAllergens = patch.allergens !== undefined ? normalizeUserAllergens(patch.allergens) : current.allergens;
  const nextBudgetPaise = patch.defaultBudgetInr !== undefined
    ? inrToPaise(patch.defaultBudgetInr)
    : inrToPaise(current.defaultBudgetInr);

  const dietOrAllergenChanged =
    nextDiet !== current.diet || JSON.stringify(nextAllergens) !== JSON.stringify(current.allergens);

  const res = await db.query<UserRow>(
    `UPDATE users
     SET name = $1, address = $2, city = $3, lat = $4, lng = $5,
         diet = $6, allergens_json = $7::jsonb, default_budget_paise = $8, updated_at = NOW()
     WHERE id = $9
     RETURNING *`,
    [
      patch.name?.trim() ?? current.name,
      patch.address?.trim() ?? current.address,
      nextCity,
      nextLat,
      nextLng,
      nextDiet,
      JSON.stringify(nextAllergens),
      nextBudgetPaise,
      userId,
    ],
  );

  // Security: invalidate any open order confirmations if diet/allergens/address changed
  if (dietOrAllergenChanged || (patch.address !== undefined && patch.address !== current.address)) {
    await db.query(
      `UPDATE order_confirmations
       SET invalidated_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
      [userId],
    );
  }

  return toPublicUser(res.rows[0]!);
}
