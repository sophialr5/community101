import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { listActivities, patchActivity } from "@/lib/api/handlers/activities";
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
        category: "climbing",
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
