import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createAttendance, removeAttendance } from "@/lib/api/handlers/attendance";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

// Dedicated Occurrence, not the shared seed fixture other tests read from — this
// module creates/deletes real Attendance rows.
describe("attendance handlers", () => {
  let occurrenceId: string;
  let memberId: string;
  let outsiderId: string;

  beforeAll(async () => {
    const activity = await prisma.activity.findFirstOrThrow({ where: { title: "Thursday Morning Run Club" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });
    memberId = member.id;
    outsiderId = outsider.id;

    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 600); // far outside any other test's window
    date.setUTCHours(0, 0, 0, 0);

    const occurrence = await prisma.occurrence.create({
      data: { activityId: activity.id, date, startsAt: date },
    });
    occurrenceId = occurrence.id;
  });

  afterAll(async () => {
    await prisma.occurrence.delete({ where: { id: occurrenceId } }); // cascades attendances
  });

  it("rejects a non-member before creating any row", async () => {
    await expect(createAttendance(outsiderId, { occurrenceId })).rejects.toBeInstanceOf(ForbiddenError);
    const rows = await prisma.attendance.findMany({ where: { occurrenceId, userId: outsiderId } });
    expect(rows.length).toBe(0);
  });

  it("throws NotFoundError for a nonexistent occurrence", async () => {
    await expect(createAttendance(memberId, { occurrenceId: "nonexistent-id" })).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  it("creates a pending-then-resolved attendance for a member with no linked Google account (marked failed)", async () => {
    // member@example.com is a seed fixture with no real Google Account row, so the
    // calendar insert step has nothing to work with and falls back to FAILED —
    // a real, legitimate code path, not a workaround.
    const attendance = await createAttendance(memberId, { occurrenceId });
    expect(attendance.userId).toBe(memberId);
    expect(attendance.calendarSyncStatus).toBe("FAILED");
  });

  it("lets the attendee remove their own attendance, and rejects everyone else", async () => {
    const attendance = await prisma.attendance.findFirstOrThrow({ where: { occurrenceId, userId: memberId } });

    await expect(removeAttendance(outsiderId, attendance.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(removeAttendance("nonexistent-user-but-real-flow", "nonexistent-id")).rejects.toBeInstanceOf(
      NotFoundError
    );

    await removeAttendance(memberId, attendance.id);
    const afterDelete = await prisma.attendance.findUnique({ where: { id: attendance.id } });
    expect(afterDelete).toBeNull();
  });
});
