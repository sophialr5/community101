import { prisma } from "@/lib/prisma";

// UNVERIFIED — built without a real EVENTBRITE_API_KEY to test against (none exists
// yet as of Phase 8). Eventbrite's public "search all events by location" API was
// restricted around 2019; a plain personal/free API key can likely only list events
// for organizations you belong to, not do the general NYC-area race/festival search
// mvp-spec §8 originally envisioned. Confirm what your key can actually access before
// trusting this module, and expect the endpoint/response shape below to need fixing
// once tested against the real API — see build-tracker.md Phase 8 for full context.
// NOT wired into /api/cron yet, on purpose, until that verification happens.
//
// Structured to match architecture.md's Eventbrite error policy: any error (401/403 =
// config problem, higher severity; 429/5xx = transient) is logged and the run is
// skipped, never surfaced to a user — retried automatically on the next day's cron.

type EventbriteEvent = {
  id: string;
  name: { text: string };
  start: { utc: string };
  venue?: { name?: string; address?: { localized_address_display?: string } };
};

export async function refreshEventbriteCache(communityId: string) {
  const apiKey = process.env.EVENTBRITE_API_KEY;
  if (!apiKey) {
    console.warn("[eventbrite] EVENTBRITE_API_KEY not set — skipping refresh");
    return { skipped: true as const, reason: "no_api_key" as const };
  }

  const organizationId = process.env.EVENTBRITE_ORGANIZATION_ID;
  if (!organizationId) {
    console.warn("[eventbrite] EVENTBRITE_ORGANIZATION_ID not set — skipping refresh");
    return { skipped: true as const, reason: "no_organization_id" as const };
  }

  let events: EventbriteEvent[];
  try {
    const response = await fetch(
      `https://www.eventbriteapi.com/v3/organizations/${organizationId}/events/?status=live`,
      { headers: { Authorization: `Bearer ${apiKey}` } }
    );

    if (!response.ok) {
      const isConfigProblem = response.status === 401 || response.status === 403;
      if (isConfigProblem) console.error(`[eventbrite] fetch failed: ${response.status}`);
      else console.warn(`[eventbrite] fetch failed: ${response.status}`);
      return { skipped: true as const, reason: `http_${response.status}` };
    }

    const body = await response.json();
    events = body.events ?? [];
  } catch (error) {
    console.error("[eventbrite] fetch threw:", error);
    return { skipped: true as const, reason: "network_error" as const };
  }

  let upserted = 0;
  for (const event of events) {
    const activity = await prisma.activity.upsert({
      where: { externalId: event.id },
      update: {
        title: event.name.text,
        location: event.venue?.address?.localized_address_display ?? event.venue?.name ?? "TBD",
      },
      create: {
        communityId,
        externalId: event.id,
        title: event.name.text,
        category: "OTHER", // no way to detect the real category from Eventbrite's response
        location: event.venue?.address?.localized_address_display ?? event.venue?.name ?? "TBD",
        recurrence: "ONE_OFF",
        source: "EVENTBRITE",
      },
    });

    const startsAt = new Date(event.start.utc);
    const date = new Date(startsAt);
    date.setUTCHours(0, 0, 0, 0);

    await prisma.occurrence.upsert({
      where: { activityId_date: { activityId: activity.id, date } },
      update: { startsAt },
      create: { activityId: activity.id, date, startsAt },
    });

    upserted++;
  }

  return { skipped: false as const, upserted };
}
