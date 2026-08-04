import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getOccurrence, patchOccurrence } from "@/lib/api/handlers/occurrences";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

describe("getOccurrence", () => {
  it("returns the occurrence for a member", async () => {
    const occurrence = await prisma.occurrence.findFirstOrThrow({
      where: { activity: { title: "Thursday Morning Run Club" }, status: "SCHEDULED" },
    });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const result = await getOccurrence(member.id, occurrence.id);
    expect(result?.id).toBe(occurrence.id);
  });

  it("rejects a non-member", async () => {
    const occurrence = await prisma.occurrence.findFirstOrThrow({
      where: { activity: { title: "Thursday Morning Run Club" }, status: "SCHEDULED" },
    });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    await expect(getOccurrence(outsider.id, occurrence.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("throws NotFoundError for a nonexistent occurrence", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    await expect(getOccurrence(member.id, "nonexistent-id")).rejects.toBeInstanceOf(NotFoundError);
  });
});

// Dedicated Occurrence, not the shared seed fixture other tests read from — this
// handler mutates it (the rain-cancellation flow).
describe("patchOccurrence", () => {
  let occurrenceId: string;
  let organizerId: string;
  let memberId: string;

  beforeAll(async () => {
    const activity = await prisma.activity.findFirstOrThrow({ where: { title: "Thursday Morning Run Club" } });
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    organizerId = organizer.id;
    memberId = member.id;

    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 700);
    date.setUTCHours(0, 0, 0, 0);

    const occurrence = await prisma.occurrence.create({
      data: { activityId: activity.id, date, startsAt: date },
    });
    occurrenceId = occurrence.id;
  });

  afterAll(async () => {
    await prisma.occurrence.delete({ where: { id: occurrenceId } });
  });

  it("lets the organizer cancel it (the rain-cancellation flow)", async () => {
    const updated = await patchOccurrence(organizerId, occurrenceId, { status: "CANCELLED" });
    expect(updated.status).toBe("CANCELLED");
  });

  it("rejects a non-organizer member", async () => {
    await expect(patchOccurrence(memberId, occurrenceId, { status: "SCHEDULED" })).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });
});
