import { prisma } from "@/lib/prisma";
import { requireCommunityMembership, requireOrganizer } from "@/lib/authorization";
import { getActivitiesForCommunity } from "@/lib/data/activities";
import { resolveDateRangePreset } from "@/lib/data/activity-filters";
import { deleteEvent } from "@/lib/google-calendar/events";
import type { ActivitiesQueryInput, PatchActivityInput } from "@/lib/api/schemas";

// GET /api/activities
export async function listActivities(userId: string, query: ActivitiesQueryInput) {
  await requireCommunityMembership(userId, query.communityId);

  // dateRange preset takes precedence when given (the filter UI's interface); explicit
  // from/to stays supported for direct API callers; otherwise the existing default.
  const defaultRange = resolveDateRangePreset(undefined);
  const { from, to } = query.dateRange
    ? resolveDateRangePreset(query.dateRange)
    : {
        from: query.from ? new Date(query.from) : defaultRange.from,
        to: query.to ? new Date(query.to) : defaultRange.to,
      };

  return getActivitiesForCommunity(query.communityId, { from, to }, userId, {
    category: query.category,
    timeOfDay: query.timeOfDay,
  });
}

// PATCH /api/activities/:id — gated by requireOrganizer.
export async function patchActivity(userId: string, activityId: string, patch: PatchActivityInput) {
  await requireOrganizer(userId, activityId);
  return prisma.activity.update({ where: { id: activityId }, data: patch });
}

// DELETE /api/activities/:id — gated by requireOrganizer. Deleting an Activity
// cascades to its Occurrences and Attendances at the DB level (schema onDelete:
// Cascade), which would silently orphan any real Google Calendar events those
// Attendances created — clean those up first, same as removeAttendance does for a
// single un-mark, before the cascade delete removes the rows out from under us.
export async function deleteActivity(userId: string, activityId: string) {
  await requireOrganizer(userId, activityId);

  const attendancesWithCalendarEvents = await prisma.attendance.findMany({
    where: { occurrence: { activityId }, gcalEventId: { not: null } },
    include: { user: { include: { accounts: { where: { provider: "google" } } } } },
  });

  for (const attendance of attendancesWithCalendarEvents) {
    const refreshToken = attendance.user.accounts[0]?.refresh_token;
    if (refreshToken && attendance.gcalEventId) {
      await deleteEvent(refreshToken, attendance.gcalEventId);
    }
  }

  await prisma.activity.delete({ where: { id: activityId } });
}
