import { describe, expect, it } from "vitest";
import { classifyCalendarError } from "@/lib/google-calendar/errors";

function gaxiosLikeError(status: number, data?: unknown) {
  return { status, response: { status, data } };
}

describe("classifyCalendarError", () => {
  it("classifies 404 as NOT_FOUND", () => {
    expect(classifyCalendarError(gaxiosLikeError(404))).toBe("NOT_FOUND");
  });

  // Confirmed live against the real Calendar API (not in architecture.md's table):
  // deleting an already-deleted event returns 410 Gone, not 404.
  it("classifies 410 (Google's actual 'already deleted' status) as NOT_FOUND", () => {
    expect(classifyCalendarError(gaxiosLikeError(410))).toBe("NOT_FOUND");
  });

  it("classifies an invalid_grant OAuth token error as REVOKED, regardless of status", () => {
    expect(classifyCalendarError(gaxiosLikeError(400, { error: "invalid_grant" }))).toBe("REVOKED");
    expect(classifyCalendarError(gaxiosLikeError(401, { error: "invalid_grant" }))).toBe("REVOKED");
  });

  it("classifies a bare 401 as EXPIRED_TOKEN", () => {
    expect(classifyCalendarError(gaxiosLikeError(401, { error: { errors: [{ reason: "authError" }] } }))).toBe(
      "EXPIRED_TOKEN"
    );
  });

  it("classifies 429 as RATE_LIMIT", () => {
    expect(classifyCalendarError(gaxiosLikeError(429))).toBe("RATE_LIMIT");
  });

  it("classifies a 403 with a rate-limit reason as RATE_LIMIT", () => {
    expect(
      classifyCalendarError(gaxiosLikeError(403, { error: { errors: [{ reason: "rateLimitExceeded" }] } }))
    ).toBe("RATE_LIMIT");
    expect(
      classifyCalendarError(gaxiosLikeError(403, { error: { errors: [{ reason: "quotaExceeded" }] } }))
    ).toBe("RATE_LIMIT");
  });

  it("does not classify an unrelated 403 as RATE_LIMIT or REVOKED", () => {
    expect(
      classifyCalendarError(gaxiosLikeError(403, { error: { errors: [{ reason: "somethingElse" }] } }))
    ).toBe("UNKNOWN");
  });

  it("classifies 500/502/503 as SERVER_ERROR", () => {
    expect(classifyCalendarError(gaxiosLikeError(500))).toBe("SERVER_ERROR");
    expect(classifyCalendarError(gaxiosLikeError(502))).toBe("SERVER_ERROR");
    expect(classifyCalendarError(gaxiosLikeError(503))).toBe("SERVER_ERROR");
  });

  it("classifies an unrecognized error as UNKNOWN", () => {
    expect(classifyCalendarError(new Error("something else entirely"))).toBe("UNKNOWN");
    expect(classifyCalendarError(null)).toBe("UNKNOWN");
  });
});
