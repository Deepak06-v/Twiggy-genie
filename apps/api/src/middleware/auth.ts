import type { NextFunction, Request, Response } from "express";
import { authenticateBearerToken, type AuthContext } from "@twiggy/commerce";
import type { TwiggyDatabase } from "@twiggy/db";
import { TwiggyError } from "@twiggy/shared";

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

export function requireAuth(db: TwiggyDatabase) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new TwiggyError("UNAUTHORIZED", "Authorization: Bearer <token> header is required.", 401);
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
