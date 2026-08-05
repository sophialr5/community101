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

  it("reports viewerIsAttending only when a viewerUserId is given", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } }); // seeded attendee
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } }); // not attending
    const from = new Date();
    const to = new Date();
    to.setUTCDate(to.getUTCDate() + 14);

    const withoutViewer = await getActivitiesForCommunity(community.id, { from, to });
    expect(withoutViewer.find((a) => a.title === "Thursday Morning Run Club")?.nextOccurrence?.viewerIsAttending).toBe(
      undefined
    );

    const asMember = await getActivitiesForCommunity(community.id, { from, to }, member.id);
    const memberNext = asMember.find((a) => a.title === "Thursday Morning Run Club")?.nextOccurrence;
    expect(memberNext?.viewerIsAttending).toBe(true);
    expect(memberNext?.viewerAttendanceId).not.toBeNull();

    const asOrganizer = await getActivitiesForCommunity(community.id, { from, to }, organizer.id);
    const organizerNext = asOrganizer.find((a) => a.title === "Thursday Morning Run Club")?.nextOccurrence;
    expect(organizerNext?.viewerIsAttending).toBe(false);
    expect(organizerNext?.viewerAttendanceId).toBeNull();
  });

  // The seeded "Thursday Morning Run Club" is category FITNESS at 7am ET (MORNING) —
  // stable, well-known values, reused here rather than standing up a new fixture.
  describe("filters", () => {
    it("category filter includes a matching category and excludes others", async () => {
      const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
      const from = new Date();
      const to = new Date();
      to.setUTCDate(to.getUTCDate() + 14);

      const fitness = await getActivitiesForCommunity(community.id, { from, to }, undefined, {
        category: "FITNESS",
      });
      expect(fitness.some((a) => a.title === "Thursday Morning Run Club")).toBe(true);

      const social = await getActivitiesForCommunity(community.id, { from, to }, undefined, { category: "SOCIAL" });
      expect(social.some((a) => a.title === "Thursday Morning Run Club")).toBe(false);
    });

    it("timeOfDay filter matches MORNING and excludes EVENING for a 7am ET occurrence", async () => {
      const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
      const from = new Date();
      const to = new Date();
      to.setUTCDate(to.getUTCDate() + 14);

      const morning = await getActivitiesForCommunity(community.id, { from, to }, undefined, {
        timeOfDay: "MORNING",
      });
      const runClubMorning = morning.find((a) => a.title === "Thursday Morning Run Club");
      expect(runClubMorning?.nextOccurrence).not.toBeNull();

      const evening = await getActivitiesForCommunity(community.id, { from, to }, undefined, {
        timeOfDay: "EVENING",
      });
      // Caught live: the activity used to still appear here with a blank card
      // (nextOccurrence: null) instead of being excluded entirely — confusing when
      // you've explicitly filtered by time and it looks like a broken result, not "no
      // evening events." Assert absence, not just a null nextOccurrence.
      expect(evening.some((a) => a.title === "Thursday Morning Run Club")).toBe(false);
    });
  });
});
