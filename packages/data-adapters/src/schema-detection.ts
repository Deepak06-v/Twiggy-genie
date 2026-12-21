import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";

export interface ParsedFileResult {
  format: "json" | "csv";
  rows: Record<string, unknown>[];
  fields: string[];
}

export function loadStructuredRecords(filePath: string, preferredKeys: string[] = []): ParsedFileResult {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Dataset file not found: ${absPath}`);
  }
  const raw = fs.readFileSync(absPath, "utf8").replace(/^\uFEFF/, "");
  const ext = path.extname(absPath).toLowerCase();

  if (ext === ".csv") {
    const records = parse(raw, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    }) as Record<string, unknown>[];
    const fields = records[0] ? Object.keys(records[0]) : [];
    return { format: "csv", rows: records, fields };
  }

  // Default to JSON
  const parsed: unknown = JSON.parse(raw);
  let rows: unknown[] = [];

  if (Array.isArray(parsed)) {
    rows = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const candidateKeys = [...preferredKeys, "restaurants", "dishes", "items", "intents", "data", "records"];
    for (const key of candidateKeys) {
      if (Array.isArray(obj[key])) {
        rows = obj[key] as unknown[];
        break;
      }
    }
    if (rows.length === 0) {
      // Fallback: first array property
      for (const value of Object.values(obj)) {
        if (Array.isArray(value)) {
          rows = value;
          break;
        }
      }
    }
  } else {
    throw new Error(`Unsupported JSON root type in ${absPath}`);
  }

  const normalizedRows = rows.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object" && !Array.isArray(r)));
  const fieldSet = new Set<string>();
  for (const r of normalizedRows.slice(0, 50)) {
    for (const k of Object.keys(r)) fieldSet.add(k);
  }
  return { format: "json", rows: normalizedRows, fields: [...fieldSet] };
}

export function pickField(
  row: Record<string, unknown>,
  candidates: readonly string[],
  customOverride?: string | string[],
): unknown {
  const ordered = customOverride
    ? [...(Array.isArray(customOverride) ? customOverride : [customOverride]), ...candidates]
    : [...candidates];

  // Exact match first
  for (const key of ordered) {
    if (Object.prototype.hasOwnProperty.call(row, key) && row[key] !== undefined) {
      return row[key];
    }
  }

  // Case-insensitive / snake-normalized match
  const lowerMap = new Map<string, string>();
  for (const actualKey of Object.keys(row)) {
    lowerMap.set(normalizeKey(actualKey), actualKey);
  }
  for (const key of ordered) {
    const hit = lowerMap.get(normalizeKey(key));
    if (hit !== undefined && row[hit] !== undefined) {
      return row[hit];
    }
  }
  return undefined;
}

function normalizeKey(k: string): string {
  return k.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

export function parseNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const cleaned = raw.replace(/[₹$,\s]|inr|rs\.?|mins?|minutes?/gi, "").trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function parseString(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  return "";
}
