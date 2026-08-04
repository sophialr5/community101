import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  createPendingAttendance,
  deleteAttendance,
  getAttendanceById,
  getFailedAttendances,
  markAttendanceFailed,
  markAttendanceSynced,
} from "@/lib/data/attendance";

// Uses its own dedicated Occurrence (not the shared seed fixture other data-access
// tests read from) since this module mutates Attendance rows — cleaned up after.
describe("attendance write helpers", () => {
  let occurrenceId: string;
  let outsiderId: string;

  beforeAll(async () => {
    const activity = await prisma.activity.findFirstOrThrow({
      where: { title: "Thursday Morning Run Club" },
    });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });
    outsiderId = outsider.id;

    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 500); // far outside any other test's window
    date.setUTCHours(0, 0, 0, 0);

    const occurrence = await prisma.occurrence.create({
      data: { activityId: activity.id, date, startsAt: date },
    });
    occurrenceId = occurrence.id;
  });

  afterAll(async () => {
    // Cascades and removes any attendance left on it too.
    await prisma.occurrence.delete({ where: { id: occurrenceId } });
  });

  it("walks through the full pending -> synced -> failed -> deleted lifecycle", async () => {
    const created = await createPendingAttendance(outsiderId, occurrenceId);
    expect(created.calendarSyncStatus).toBe("PENDING");
    expect(created.gcalEventId).toBeNull();

    const fetched = await getAttendanceById(created.id);
    expect(fetched?.id).toBe(created.id);

    const synced = await markAttendanceSynced(created.id, "fake-gcal-event-id");
    expect(synced.calendarSyncStatus).toBe("SYNCED");
    expect(synced.gcalEventId).toBe("fake-gcal-event-id");

    const failed = await markAttendanceFailed(created.id);
    expect(failed.calendarSyncStatus).toBe("FAILED");

    const failedRows = await getFailedAttendances();
    expect(failedRows.some((a) => a.id === created.id)).toBe(true);

    await deleteAttendance(created.id);
    const afterDelete = await getAttendanceById(created.id);
    expect(afterDelete).toBeNull();
  });
});
