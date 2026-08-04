import { describe, expect, it } from "vitest";
import { attemptWithTokenRefresh, callWithRetry } from "@/lib/google-calendar/orchestration";
import { RevokedAccessError } from "@/lib/google-calendar/errors";

function gaxiosLikeError(status: number, data?: unknown) {
  return { status, response: { status, data } };
}

const expiredTokenError = gaxiosLikeError(401, { error: { errors: [{ reason: "authError" }] } });
const revokedError = gaxiosLikeError(400, { error: "invalid_grant" });
const rateLimitError = gaxiosLikeError(429);
const serverError = gaxiosLikeError(503);
const unrelatedError = new Error("some other failure");

describe("attemptWithTokenRefresh", () => {
  it("retries exactly once, invisibly, on EXPIRED_TOKEN", async () => {
    let calls = 0;
    const result = await attemptWithTokenRefresh(async () => {
      calls++;
      if (calls === 1) throw expiredTokenError;
      return "ok";
    });

    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });

  it("throws RevokedAccessError immediately on REVOKED, no retry", async () => {
    let calls = 0;
    await expect(
      attemptWithTokenRefresh(async () => {
        calls++;
        throw revokedError;
      })
    ).rejects.toBeInstanceOf(RevokedAccessError);

    expect(calls).toBe(1);
  });

  it("does not retry unrelated errors", async () => {
    let calls = 0;
    await expect(
      attemptWithTokenRefresh(async () => {
        calls++;
        throw unrelatedError;
      })
    ).rejects.toThrow("some other failure");

    expect(calls).toBe(1);
  });
});

describe("callWithRetry", () => {
  it("backs off and retries on RATE_LIMIT, then succeeds", async () => {
    let calls = 0;
    const result = await callWithRetry(async () => {
      calls++;
      if (calls < 2) throw rateLimitError;
      return "ok";
    });

    expect(result).toBe("ok");
    expect(calls).toBe(2);
  }, 10000);

  it("backs off and retries on SERVER_ERROR, then succeeds", async () => {
    let calls = 0;
    const result = await callWithRetry(async () => {
      calls++;
      if (calls < 2) throw serverError;
      return "ok";
    });

    expect(result).toBe("ok");
    expect(calls).toBe(2);
  }, 10000);

  it("does not retry REVOKED through the backoff layer", async () => {
    let calls = 0;
    await expect(
      callWithRetry(async () => {
        calls++;
        throw revokedError;
      })
    ).rejects.toBeInstanceOf(RevokedAccessError);

    expect(calls).toBe(1);
  });

  it("does not retry an unrelated error through the backoff layer", async () => {
    let calls = 0;
    await expect(
      callWithRetry(async () => {
        calls++;
        throw unrelatedError;
      })
    ).rejects.toThrow("some other failure");

    expect(calls).toBe(1);
  });
});
