import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { generateUpcomingOccurrences } from "@/lib/cron/generate-occurrences";

// Dedicated Activity, not the shared "Thursday Morning Run Club" seed fixture — its
// seeded Occurrence date doesn't actually fall on dayOfWeek (pre-existing, from before
// dayOfWeek-based generation existed), so running the real generator against it would
// create a different, possibly-earlier real Thursday and could destabilize other
// tests/pages that assume the seeded Occurrence is "the next one."
describe("generateUpcomingOccurrences", () => {
  let communityId: string;
  let organizerId: string;

  afterAll(async () => {
    await prisma.community.delete({ where: { id: communityId } }); // cascades activity + occurrences
  });

  it("creates Occurrence rows for every upcoming instance of the Activity's dayOfWeek, idempotently", async () => {
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    organizerId = organizer.id;

    const community = await prisma.community.create({
      data: { name: "Cron Test Community", inviteCode: `cron-test-${Date.now()}` },
    });
    communityId = community.id;

    const activity = await prisma.activity.create({
      data: {
        communityId,
        organizerId,
        title: "Cron Test Weekly Activity",
        category: "OTHER",
        location: "Nowhere",
        recurrence: "WEEKLY",
        dayOfWeek: 2, // Tuesday
        defaultStartTime: "07:00",
      },
    });

    const first = await generateUpcomingOccurrences(14);
    expect(first.activitiesMissingStartTime).toBe(0);

    const occurrences = await prisma.occurrence.findMany({ where: { activityId: activity.id } });
    expect(occurrences.length).toBeGreaterThan(0);
    for (const occ of occurrences) {
      expect(occ.date.getUTCDay()).toBe(2); // every generated date is actually a Tuesday
      expect(occ.startsAt.getUTCHours()).toBe(11); // 7am ET -> 11:00 UTC (fixed EDT offset)
    }

    const second = await generateUpcomingOccurrences(14);
    const occurrencesAfterSecond = await prisma.occurrence.count({ where: { activityId: activity.id } });
    expect(occurrencesAfterSecond).toBe(occurrences.length); // idempotent, no duplicates
    expect(second.occurrencesEnsured).toBeGreaterThan(0); // still "ensures" them, just no new rows
  });

  it("skips activities with no defaultStartTime, without throwing or creating rows", async () => {
    const noTimeActivity = await prisma.activity.create({
      data: {
        communityId,
        organizerId,
        title: "Cron Test No-Time Activity",
        category: "OTHER",
        location: "Nowhere",
        recurrence: "WEEKLY",
        dayOfWeek: 3,
      },
    });

    const result = await generateUpcomingOccurrences(14);
    expect(result.activitiesMissingStartTime).toBeGreaterThan(0);

    const occurrences = await prisma.occurrence.count({ where: { activityId: noTimeActivity.id } });
    expect(occurrences).toBe(0);
  });
});
