import { classifyCalendarError, RevokedAccessError } from "@/lib/google-calendar/errors";
import { withExponentialBackoff } from "@/lib/google-calendar/retry";

// Split out from events.ts so this control-flow logic — which of the six error rows in
// architecture.md's Google Calendar error table gets a retry, and how — can be unit
// tested against a fake `attempt` function, without a real network call.

// One invisible retry on an unexpected 401 (architecture.md: "Refresh via the stored
// refresh_token, retry once. Invisible to the user."). REVOKED short-circuits — no
// retry, the caller marks the Attendance failed and surfaces the reconnect banner.
export async function attemptWithTokenRefresh<T>(attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    const kind = classifyCalendarError(error);
    if (kind === "REVOKED") throw new RevokedAccessError();
    if (kind === "EXPIRED_TOKEN") return attempt();
    throw error;
  }
}

// 403/429 rate-limit and 5xx get exponential backoff; everything else (including a
// RevokedAccessError, which classifyCalendarError sees as UNKNOWN since it's not a raw
// Gaxios error) is deliberately excluded from shouldRetry's allowlist, so it fails fast.
export function callWithRetry<T>(attempt: () => Promise<T>): Promise<T> {
  return withExponentialBackoff(() => attemptWithTokenRefresh(attempt), {
    shouldRetry: (error) => {
      const kind = classifyCalendarError(error);
      return kind === "RATE_LIMIT" || kind === "SERVER_ERROR";
    },
  });
}
