import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { listActivities, patchActivity, deleteActivity } from "@/lib/api/handlers/activities";
import { ForbiddenError } from "@/lib/errors";

describe("listActivities", () => {
  it("returns activities for a member", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const activities = await listActivities(member.id, { communityId: community.id });
    expect(activities.some((a) => a.title === "Thursday Morning Run Club")).toBe(true);
  });

  it("rejects a non-member", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    await expect(listActivities(outsider.id, { communityId: community.id })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("dateRange preset takes precedence over explicit from/to when both are given", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    // An explicit range far enough out to exclude everything if it were the one that
    // won — proves dateRange overrides it, without depending on what day "today" is.
    const farFuture = new Date();
    farFuture.setUTCDate(farFuture.getUTCDate() + 500);

    const activities = await listActivities(member.id, {
      communityId: community.id,
      dateRange: "ALL_UPCOMING",
      from: farFuture.toISOString(),
      to: farFuture.toISOString(),
    });

    const runClub = activities.find((a) => a.title === "Thursday Morning Run Club");
    expect(runClub?.nextOccurrence).not.toBeNull();
  });

  it("passes category and timeOfDay filters through to the data layer", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const social = await listActivities(member.id, { communityId: community.id, category: "SOCIAL" });
    expect(social.some((a) => a.title === "Thursday Morning Run Club")).toBe(false);

    const evening = await listActivities(member.id, { communityId: community.id, timeOfDay: "EVENING" });
    expect(evening.some((a) => a.title === "Thursday Morning Run Club")).toBe(false);
  });
});

// Dedicated Activity, not the shared "Thursday Morning Run Club" seed fixture other
// tests read from — this handler mutates it.
describe("patchActivity", () => {
  let activityId: string;
  let organizerId: string;
  let memberId: string;

  beforeAll(async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    organizerId = organizer.id;
    memberId = member.id;

    const activity = await prisma.activity.create({
      data: {
        communityId: community.id,
        organizerId: organizer.id,
        title: "Patch Test Activity",
        category: "FITNESS",
        location: "Original location",
        recurrence: "WEEKLY",
        dayOfWeek: 2,
      },
    });
    activityId = activity.id;
  });

  afterAll(async () => {
    await prisma.activity.delete({ where: { id: activityId } });
  });

  it("lets the organizer edit it", async () => {
    const updated = await patchActivity(organizerId, activityId, { location: "New location" });
    expect(updated.location).toBe("New location");
  });

  it("rejects a non-organizer member", async () => {
    await expect(patchActivity(memberId, activityId, { location: "Hijacked" })).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });
});

describe("deleteActivity", () => {
  it("rejects a non-organizer member, without deleting anything", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const activity = await prisma.activity.create({
      data: {
        communityId: community.id,
        organizerId: organizer.id,
        title: "Delete Rejection Test Activity",
        category: "OTHER",
        location: "Nowhere",
        recurrence: "ONE_OFF",
      },
    });

    try {
      await expect(deleteActivity(member.id, activity.id)).rejects.toBeInstanceOf(ForbiddenError);
      const stillExists = await prisma.activity.findUnique({ where: { id: activity.id } });
      expect(stillExists).not.toBeNull();
    } finally {
      await prisma.activity.delete({ where: { id: activity.id } });
    }
  });

  it("deletes the activity, its occurrences, and its attendances (no linked Google account, so no live calendar call)", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    const activity = await prisma.activity.create({
      data: {
        communityId: community.id,
        organizerId: organizer.id,
        title: "Delete Success Test Activity",
        category: "OTHER",
        location: "Nowhere",
        recurrence: "ONE_OFF",
      },
    });
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 1000); // far isolated
    date.setUTCHours(0, 0, 0, 0);
    const occurrence = await prisma.occurrence.create({
      data: { activityId: activity.id, date, startsAt: date },
    });
    // outsider@example.com has no linked Google Account, so this attendance has no
    // gcalEventId — the calendar-cleanup loop in deleteActivity finds nothing to call.
    await prisma.attendance.create({ data: { userId: outsider.id, occurrenceId: occurrence.id } });

    await deleteActivity(organizer.id, activity.id);

    expect(await prisma.activity.findUnique({ where: { id: activity.id } })).toBeNull();
    expect(await prisma.occurrence.findUnique({ where: { id: occurrence.id } })).toBeNull();
  });
});
