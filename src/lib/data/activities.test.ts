import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getActivitiesForCommunity } from "@/lib/data/activities";

describe("getActivitiesForCommunity", () => {
  it("returns the activity with its next occurrence, attendance count, and attendee preview", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const from = new Date();
    const to = new Date();
    to.setUTCDate(to.getUTCDate() + 14);

    const activities = await getActivitiesForCommunity(community.id, { from, to });
    const runClub = activities.find((a) => a.title === "Thursday Morning Run Club");

    expect(runClub).toBeDefined();
    expect(runClub?.nextOccurrence).not.toBeNull();
    expect(runClub?.nextOccurrence?.attendanceCount).toBeGreaterThan(0);
    expect(runClub?.nextOccurrence?.attendeePreview.length).toBeGreaterThan(0);
    expect(runClub?.nextOccurrence?.attendeePreview.length).toBeLessThanOrEqual(3);
  });

  it("excludes occurrences outside the { from, to } window", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const farFuture = new Date();
    farFuture.setUTCDate(farFuture.getUTCDate() + 100);
    const evenFurther = new Date();
    evenFurther.setUTCDate(evenFurther.getUTCDate() + 200);

    const activities = await getActivitiesForCommunity(community.id, { from: farFuture, to: evenFurther });
    const runClub = activities.find((a) => a.title === "Thursday Morning Run Club");

    expect(runClub?.nextOccurrence).toBeNull();
  });
});
