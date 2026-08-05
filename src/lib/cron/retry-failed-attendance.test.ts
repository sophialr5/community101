import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { retryFailedAttendances } from "@/lib/cron/retry-failed-attendance";

// Only the safe, DB-only path (no linked Google account -> stays failed) runs here —
// consistent with Phase 5's policy of keeping real Google Calendar API calls out of
// the automated suite. The "successfully retries and syncs" path needs a real
// refresh_token and was verified live instead (see build-tracker.md).
describe("retryFailedAttendances", () => {
  let occurrenceId: string;
  let attendanceId: string;

  beforeAll(async () => {
    const activity = await prisma.activity.findFirstOrThrow({ where: { title: "Thursday Morning Run Club" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } }); // no linked Google Account

    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 800); // far outside any other test's window
    date.setUTCHours(0, 0, 0, 0);

    const occurrence = await prisma.occurrence.create({
      data: { activityId: activity.id, date, startsAt: date },
    });
    occurrenceId = occurrence.id;

    const attendance = await prisma.attendance.create({
      data: { userId: outsider.id, occurrenceId, calendarSyncStatus: "FAILED" },
    });
    attendanceId = attendance.id;
  });

  afterAll(async () => {
    await prisma.occurrence.delete({ where: { id: occurrenceId } }); // cascades the attendance
  });

  it("leaves a FAILED attendance FAILED when the user has no linked Google account, without throwing", async () => {
    const result = await retryFailedAttendances();

    expect(result.attempted).toBeGreaterThan(0);
    expect(result.stillFailed).toBeGreaterThan(0);

    const attendance = await prisma.attendance.findUniqueOrThrow({ where: { id: attendanceId } });
    expect(attendance.calendarSyncStatus).toBe("FAILED");
  });
});
