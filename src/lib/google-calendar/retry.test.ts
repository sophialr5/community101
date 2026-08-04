import { describe, expect, it } from "vitest";
import { withExponentialBackoff } from "@/lib/google-calendar/retry";

// Tiny delays so this stays fast — the actual 500ms/1s/2s values are covered by
// reading retry.ts, not re-verified by timing a real test.
const FAST_DELAYS = [1, 1, 1];

describe("withExponentialBackoff", () => {
  it("returns the result immediately on success, no retries", async () => {
    let calls = 0;
    const result = await withExponentialBackoff(async () => {
      calls++;
      return "ok";
    });

    expect(result).toBe("ok");
    expect(calls).toBe(1);
  });

  it("retries up to the number of delays, then succeeds", async () => {
    let calls = 0;
    const result = await withExponentialBackoff(
      async () => {
        calls++;
        if (calls < 3) throw new Error("transient");
        return "ok";
      },
      { delaysMs: FAST_DELAYS }
    );

    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("throws after exhausting all retries", async () => {
    let calls = 0;
    await expect(
      withExponentialBackoff(
        async () => {
          calls++;
          throw new Error("always fails");
        },
        { delaysMs: FAST_DELAYS }
      )
    ).rejects.toThrow("always fails");

    expect(calls).toBe(FAST_DELAYS.length + 1); // initial attempt + one per delay
  });

  it("does not retry when shouldRetry returns false", async () => {
    let calls = 0;
    await expect(
      withExponentialBackoff(
        async () => {
          calls++;
          throw new Error("non-retryable");
        },
        { delaysMs: FAST_DELAYS, shouldRetry: () => false }
      )
    ).rejects.toThrow("non-retryable");

    expect(calls).toBe(1);
  });
});
