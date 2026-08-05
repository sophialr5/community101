import { prisma } from "@/lib/prisma";
import { PUBLIC_USER_SELECT } from "@/lib/data/public-user-select";

// Activities tab Server Component; GET /api/activities polling.
// One batched query (no N+1) — the trap is looping per-Activity to fetch its next
// Occurrence and attendance count. { from, to } bounds it to current + ~2 weeks by
// default, never every Occurrence ever created (architecture.md Data access).
//
// viewerUserId is optional and additive (backward compatible with existing two-arg
// callers/tests) — when given, a second lean query (not per-activity, so still O(1)
// queries regardless of activity count) reports whether the viewer is attending each
// activity's next Occurrence, which the "I'm in" button needs to render correctly.
export async function getActivitiesForCommunity(
  communityId: string,
  { from, to }: { from: Date; to: Date },
  viewerUserId?: string
) {
  const [activities, viewerAttendances] = await Promise.all([
    prisma.activity.findMany({
      where: { communityId },
      include: {
        occurrences: {
          where: { date: { gte: from, lte: to } },
          orderBy: { date: "asc" },
          take: 1,
          include: {
            attendances: {
              take: 3,
              include: { user: { select: PUBLIC_USER_SELECT } },
            },
            _count: { select: { attendances: true } },
          },
        },
      },
    }),
    viewerUserId
      ? prisma.attendance.findMany({
          where: { userId: viewerUserId, occurrence: { activity: { communityId } } },
          select: { id: true, occurrenceId: true },
        })
      : Promise.resolve([]),
  ]);

  const viewerAttendanceByOccurrenceId = new Map(viewerAttendances.map((a) => [a.occurrenceId, a.id]));

  return activities.map((activity) => {
    const { occurrences, ...activityFields } = activity;
    const next = occurrences[0] ?? null;

    return {
      ...activityFields,
      nextOccurrence: next
        ? {
            id: next.id,
            date: next.date,
            startsAt: next.startsAt,
            locationOverride: next.locationOverride,
            status: next.status,
            attendanceCount: next._count.attendances,
            attendeePreview: next.attendances.map((a) => a.user),
            viewerIsAttending: viewerUserId ? viewerAttendanceByOccurrenceId.has(next.id) : undefined,
            viewerAttendanceId: viewerAttendanceByOccurrenceId.get(next.id) ?? null,
          }
        : null,
    };
  });
}
