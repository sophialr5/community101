// Pure classification of Google API errors against the table in architecture.md's
// "Error handling: external API failures" > Google Calendar. No network calls here —
// keeps this unit-testable with synthetic error objects.

export class RevokedAccessError extends Error {
  constructor(message = "Google Calendar access has been revoked") {
    super(message);
    this.name = "RevokedAccessError";
  }
}

export type CalendarErrorKind =
  | "NOT_FOUND" // 404, or 410 (Google's actual code for "already deleted" on delete —
  // confirmed live, not in architecture.md's table) — treated as success, deletes are idempotent
  | "EXPIRED_TOKEN" // 401 — normal, access tokens expire hourly; refresh + retry once
  | "REVOKED" // invalid_grant — user revoked access; no retry, reconnect banner
  | "RATE_LIMIT" // 429, or 403 with a quota/rate-limit reason — exponential backoff
  | "SERVER_ERROR" // 5xx — same backoff policy as RATE_LIMIT
  | "UNKNOWN";

function getStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const err = error as { status?: number; response?: { status?: number } };
  return err.status ?? err.response?.status;
}

// Google's error body shape differs between the OAuth token endpoint (string reason,
// e.g. "invalid_grant") and the Calendar API itself (nested reason, e.g.
// "rateLimitExceeded").
function getGoogleErrorReason(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const err = error as {
    response?: { data?: { error?: string | { errors?: { reason?: string }[] } } };
  };
  const errorField = err.response?.data?.error;
  if (typeof errorField === "string") return errorField;
  return errorField?.errors?.[0]?.reason;
}

export function classifyCalendarError(error: unknown): CalendarErrorKind {
  const status = getStatus(error);
  const reason = getGoogleErrorReason(error);

  if (status === 404 || status === 410) return "NOT_FOUND";
  if (reason === "invalid_grant") return "REVOKED";
  if (status === 401) return "EXPIRED_TOKEN";
  if (status === 429) return "RATE_LIMIT";
  if (status === 403 && ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded"].includes(reason ?? "")) {
    return "RATE_LIMIT";
  }
  if (status !== undefined && status >= 500 && status < 600) return "SERVER_ERROR";
  return "UNKNOWN";
}
