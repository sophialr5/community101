import { describe, expect, it } from "vitest";
import { refreshEventbriteCache } from "@/lib/eventbrite/refresh-cache";

// Only the graceful-skip path is tested — everything past the API key/org id checks
// is unverified against the real Eventbrite API (see the module's own header comment)
// and shouldn't be asserted on until it's actually been tested against a real key.
describe("refreshEventbriteCache", () => {
  it("skips gracefully without throwing when EVENTBRITE_API_KEY isn't set", async () => {
    // .env's EVENTBRITE_API_KEY is "" (blank) as of Phase 8 — no real key exists yet.
    const result = await refreshEventbriteCache("any-community-id");
    expect(result.skipped).toBe(true);
    if (result.skipped) expect(result.reason).toBe("no_api_key");
  });
});
