import { prisma } from "@/lib/prisma";

// Shared by POST /api/attendance (Phase 6) and the cron retry sweep (Phase 8) — written
// once here rather than each writing its own Prisma calls (architecture.md Data access).
// DB-only: the actual Google Calendar API calls live in Phase 5's calendar service
// module; Route Handlers compose that with these functions.

export function createPendingAttendance(userId: string, occurrenceId: string) {
  return prisma.attendance.create({
    data: { userId, occurrenceId, calendarSyncStatus: "PENDING" },
  });
}

export function markAttendanceSynced(attendanceId: string, gcalEventId: string) {
  return prisma.attendance.update({
    where: { id: attendanceId },
    data: { calendarSyncStatus: "SYNCED", gcalEventId },
  });
}

export function markAttendanceFailed(attendanceId: string) {
  return prisma.attendance.update({
    where: { id: attendanceId },
    data: { calendarSyncStatus: "FAILED" },
  });
}

export function getAttendanceById(attendanceId: string) {
  return prisma.attendance.findUnique({ where: { id: attendanceId } });
}

export function deleteAttendance(attendanceId: string) {
  return prisma.attendance.delete({ where: { id: attendanceId } });
}

// Reconnect banner (Phase 9, architecture.md Retry & reconnect): a lean existence
// check, not the full failed rows the cron sweep needs — the shared (app) layout calls
// this on every page load, so it stays a single indexed lookup rather than fetching
// rows nothing here uses.
export async function hasFailedCalendarSync(userId: string): Promise<boolean> {
  const failed = await prisma.attendance.findFirst({
    where: { userId, calendarSyncStatus: "FAILED" },
    select: { id: true },
  });
  return failed !== null;
}

// Cron retry sweep target: failed rows, plus enough to actually retry the calendar
// insert (the user's Google account tokens, the occurrence/activity details).
export function getFailedAttendances() {
  return prisma.attendance.findMany({
    where: { calendarSyncStatus: "FAILED" },
    include: {
      user: { include: { accounts: { where: { provider: "google" } } } },
      occurrence: { include: { activity: true } },
    },
  });
}
