import type { NextFunction, Request, Response } from "express";
import { authenticateBearerToken, type AuthContext } from "@twiggy/commerce";
import type { TwiggyDatabase } from "@twiggy/db";
import { TwiggyError } from "@twiggy/shared";

export const SESSION_COOKIE_NAME = "twiggy_session";

declare global {
  namespace Express {
    interface Request {
      twiggyAuth?: AuthContext;
      rawBearerToken?: string;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function extractCookieToken(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== "string") return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim()) || null;
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, ttlHours = 168): void {
  const isProd = process.env.NODE_ENV === "production";
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: ttlHours * 3600 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === "production";
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
}

/**
 * Authenticates REST requests via Authorization: Bearer <token> OR HttpOnly session cookie.
 */
export function requireAuth(db: TwiggyDatabase, options?: { bearerOnly?: boolean }) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = options?.bearerOnly
        ? extractBearerToken(req)
        : (extractBearerToken(req) ?? extractCookieToken(req));
      if (!token) {
        throw new TwiggyError(
          "UNAUTHORIZED",
          options?.bearerOnly
            ? "Authorization: Bearer <token> header is required."
            : "Authentication required via Bearer token or session cookie.",
          401,
        );
      }
      const ctx = await authenticateBearerToken(db, token);
      req.twiggyAuth = ctx;
      req.rawBearerToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };
}
