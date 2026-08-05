import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/cron/route";

// Doesn't touch next/headers or cookies, so unlike the session-gated routes, this can
// be called directly with a plain Request — no real HTTP server needed.
describe("GET /api/cron", () => {
  it("rejects a request without the correct CRON_SECRET bearer token", async () => {
    const request = new Request("http://localhost/api/cron", {
      headers: { authorization: "Bearer wrong-secret" },
    });

    const response = await GET(request);
    expect(response.status).toBe(401);
  });

  it("rejects a request with no authorization header at all", async () => {
    const request = new Request("http://localhost/api/cron");
    const response = await GET(request);
    expect(response.status).toBe(401);
  });

  // The authorized/success path isn't tested here on purpose: generateUpcomingOccurrences
  // and retryFailedAttendances are both global (not scoped to a test fixture), and the
  // latter can make a real Google Calendar API call if any FAILED attendance with a
  // linked account exists anywhere in the DB at test time -- not a safe invariant to
  // depend on in an automated suite. The individual jobs are covered by their own
  // properly-isolated tests; the success path here was verified live instead (see
  // build-tracker.md).
});
