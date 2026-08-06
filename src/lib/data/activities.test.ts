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

  // The seeded "Thursday Morning Run Club" is category FITNESS, dayOfWeek 4 (Thursday),
  // 7am ET — reused here for the same reason as the filters block above. These signals
  // are passive (sort + a flag for the UI to dim), never a hard exclusion — unlike the
  // filters above, an activity never disappears from the array because of them.
  describe("interest and availability signals", () => {
    it("flags matchesInterest when the viewer's interests include the activity's category", async () => {
      const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
      const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
      const from = new Date();
      const to = new Date();
      to.setUTCDate(to.getUTCDate() + 14);

      try {
        await prisma.user.update({ where: { id: member.id }, data: { interestedCategories: ["FITNESS"] } });
        const interested = await getActivitiesForCommunity(community.id, { from, to }, member.id);
        expect(interested.find((a) => a.title === "Thursday Morning Run Club")?.matchesInterest).toBe(true);

        await prisma.user.update({ where: { id: member.id }, data: { interestedCategories: ["SOCIAL"] } });
        const notInterested = await getActivitiesForCommunity(community.id, { from, to }, member.id);
        expect(notInterested.find((a) => a.title === "Thursday Morning Run Club")?.matchesInterest).toBe(false);
      } finally {
        await prisma.user.update({ where: { id: member.id }, data: { interestedCategories: [] } });
      }
    });

    it("sorts matchesInterest activities first without dropping non-matches", async () => {
      const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
      const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
      const from = new Date();
      const to = new Date();
      to.setUTCDate(to.getUTCDate() + 14);

      try {
        await prisma.user.update({ where: { id: member.id }, data: { interestedCategories: ["FITNESS"] } });
        const results = await getActivitiesForCommunity(community.id, { from, to }, member.id);
        const runClubIndex = results.findIndex((a) => a.title === "Thursday Morning Run Club");
        const firstNonMatchIndex = results.findIndex((a) => !a.matchesInterest);

        expect(runClubIndex).toBeGreaterThanOrEqual(0);
        // Every non-matching activity present should come after the matching one —
        // not that matches are the only thing in the array.
        if (firstNonMatchIndex !== -1) expect(runClubIndex).toBeLessThan(firstNonMatchIndex);
      } finally {
        await prisma.user.update({ where: { id: member.id }, data: { interestedCategories: [] } });
      }
    });

    it("flags viewerUnavailable only when the viewer explicitly marked that NY day-of-week unavailable", async () => {
      const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
      const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
      const from = new Date();
      const to = new Date();
      to.setUTCDate(to.getUTCDate() + 14);

      try {
        // No Availability row at all — default is available, nothing dimmed.
        const before = await getActivitiesForCommunity(community.id, { from, to }, member.id);
        expect(before.find((a) => a.title === "Thursday Morning Run Club")?.nextOccurrence?.viewerUnavailable).toBe(
          false
        );

        // Thursday = dayOfWeek 4, explicitly marked unavailable.
        await prisma.availability.upsert({
          where: { userId_dayOfWeek: { userId: member.id, dayOfWeek: 4 } },
          update: { isOpen: false },
          create: { userId: member.id, dayOfWeek: 4, isOpen: false },
        });
        const after = await getActivitiesForCommunity(community.id, { from, to }, member.id);
        const runClub = after.find((a) => a.title === "Thursday Morning Run Club");
        expect(runClub?.nextOccurrence?.viewerUnavailable).toBe(true);
        // Dimmed, not dropped — still present in the results.
        expect(runClub).toBeDefined();
      } finally {
        await prisma.availability.deleteMany({ where: { userId: member.id } });
      }
    });
  });
});
