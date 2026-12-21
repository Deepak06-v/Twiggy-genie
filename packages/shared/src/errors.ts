export type TwiggyErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VALIDATION_ERROR"
  | "RATE_LIMITED"
  | "ALLERGEN_VIOLATION"
  | "UNKNOWN_ALLERGENS"
  | "DIET_VIOLATION"
  | "UNKNOWN_DIET"
  | "BUDGET_EXCEEDED"
  | "RESTAURANT_CLOSED"
  | "OUT_OF_DELIVERY_AREA"
  | "DISH_UNAVAILABLE"
  | "MIXED_RESTAURANT_CART"
  | "EMPTY_CART"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CONFIRMATION_STALE"
  | "HIGH_VALUE_APPROVAL_REQUIRED"
  | "INVALID_APPROVAL_TOKEN"
  | "ORDER_NOT_CANCELLABLE"
  | "INVALID_STATUS_TRANSITION"
  | "DATASET_NOT_READY"
  | "INTERNAL_ERROR";

export class TwiggyError extends Error {
  public readonly code: TwiggyErrorCode;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: TwiggyErrorCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "TwiggyError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function isTwiggyError(err: unknown): err is TwiggyError {
  return err instanceof TwiggyError;
}
