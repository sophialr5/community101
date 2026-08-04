import { prisma } from "@/lib/prisma";
import { requireCommunityMembership } from "@/lib/authorization";
import { NotFoundError, ForbiddenError } from "@/lib/errors";
import {
  createPendingAttendance,
  markAttendanceSynced,
  markAttendanceFailed,
  getAttendanceById,
  deleteAttendance as deleteAttendanceRow,
} from "@/lib/data/attendance";
import { insertEvent, deleteEvent } from "@/lib/google-calendar/events";
import type { CreateAttendanceInput } from "@/lib/api/schemas";

async function getGoogleRefreshToken(userId: string): Promise<string | null> {
  const account = await prisma.account.findFirst({ where: { userId, provider: "google" } });
  return account?.refresh_token ?? null;
}

// POST /api/attendance's business logic — insert Attendance (pending) -> attempt
// calendar insert -> update to synced/failed (architecture.md Mutation layer).
// Marking "I'm in" always succeeds in the app; the calendar write is best-effort.
export async function createAttendance(userId: string, input: CreateAttendanceInput) {
  const occurrence = await prisma.occurrence.findUnique({
    where: { id: input.occurrenceId },
    include: { activity: true },
  });
  if (!occurrence) throw new NotFoundError("Occurrence not found");

  await requireCommunityMembership(userId, occurrence.activity.communityId);

  const attendance = await createPendingAttendance(userId, occurrence.id);

  const refreshToken = await getGoogleRefreshToken(userId);
  if (!refreshToken) return markAttendanceFailed(attendance.id);

  try {
    const event = await insertEvent(refreshToken, {
      summary: occurrence.activity.title,
      location: occurrence.locationOverride ?? occurrence.activity.location,
      startDateTime: occurrence.startsAt.toISOString(),
      endDateTime: new Date(occurrence.startsAt.getTime() + 60 * 60 * 1000).toISOString(),
    });
    if (!event.id) throw new Error("Google did not return an event id");
    return markAttendanceSynced(attendance.id, event.id);
  } catch {
    return markAttendanceFailed(attendance.id);
  }
}

// DELETE /api/attendance/:id — delete the calendar event if gcal_event_id is set,
// then delete the row (architecture.md Mutation layer).
export async function removeAttendance(userId: string, attendanceId: string) {
  const attendance = await getAttendanceById(attendanceId);
  if (!attendance) throw new NotFoundError("Attendance not found");
  if (attendance.userId !== userId) throw new ForbiddenError("Not your attendance");

  if (attendance.gcalEventId) {
    const refreshToken = await getGoogleRefreshToken(userId);
    if (refreshToken) await deleteEvent(refreshToken, attendance.gcalEventId);
  }

  await deleteAttendanceRow(attendanceId);
}
