import { prisma } from "@/lib/prisma";
import { PUBLIC_USER_SELECT } from "@/lib/data/public-user-select";
import { matchesTimeOfDayBucket, type TimeOfDayBucket } from "@/lib/data/activity-filters";
import { utcToNyDayOfWeek } from "@/lib/timezone";
import type { ActivityCategory } from "@/generated/prisma/enums";

// Bounded, not unbounded — enough occurrences per activity within the window to filter
// by time-of-day in application code (Prisma can't push an "hour in NY time" condition
// into the query) without risking an actual unbounded fetch.
const MAX_OCCURRENCES_PER_ACTIVITY_IN_WINDOW = 20;

// Activities tab Server Component; GET /api/activities polling.
// One batched query (no N+1) — the trap is looping per-Activity to fetch its next
// Occurrence and attendance count. { from, to } bounds it to current + ~2 weeks by
// default, never every Occurrence ever created (architecture.md Data access).
//
// viewerUserId is optional and additive (backward compatible with existing two-arg
// callers/tests) — when given, a second lean query (not per-activity, so still O(1)
// queries regardless of activity count) reports whether the viewer is attending each
// activity's next Occurrence, which the "I'm in" button needs to render correctly. The
// same viewerUserId also drives two passive signals — never a hard filter/exclusion,
// only ordering + a flag the UI can use to highlight/dim (see matchesInterest,
// viewerUnavailable below; product decision, not a technical constraint):
//  - matchesInterest: the Activity's category is one the viewer marked as an interest
//    (User.interestedCategories) — used to sort matches first and highlight the card.
//  - nextOccurrence.viewerUnavailable: the viewer explicitly marked that NY-local
//    day-of-week unavailable (Availability.isOpen = false) — used to dim the card.
//    A day with no Availability row at all is "available" by default, so a viewer who
//    never touched their availability never sees anything dimmed.
//
// filters is likewise optional and additive — see activity-filters.ts's header comment
// for how to add another one later.
export async function getActivitiesForCommunity(
  communityId: string,
  { from, to }: { from: Date; to: Date },
  viewerUserId?: string,
  filters?: { category?: ActivityCategory; timeOfDay?: TimeOfDayBucket }
) {
  const [activities, viewerAttendances, viewerProfile] = await Promise.all([
    prisma.activity.findMany({
      where: { communityId, ...(filters?.category && { category: filters.category }) },
      include: {
        occurrences: {
          where: { date: { gte: from, lte: to } },
          orderBy: { date: "asc" },
          take: MAX_OCCURRENCES_PER_ACTIVITY_IN_WINDOW,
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
    viewerUserId
      ? prisma.user.findUnique({
          where: { id: viewerUserId },
          select: { interestedCategories: true, availability: true },
        })
      : Promise.resolve(null),
  ]);

  const viewerAttendanceByOccurrenceId = new Map(viewerAttendances.map((a) => [a.occurrenceId, a.id]));
  const viewerInterests = new Set(viewerProfile?.interestedCategories ?? []);
  const unavailableDays = new Set(
    (viewerProfile?.availability ?? []).filter((a) => !a.isOpen).map((a) => a.dayOfWeek)
  );

  return activities
    .map((activity) => {
      const { occurrences, ...activityFields } = activity;
      const next = occurrences.find((o) => matchesTimeOfDayBucket(o.startsAt, filters?.timeOfDay)) ?? null;

      return {
        ...activityFields,
        matchesInterest: viewerInterests.has(activity.category),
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
              viewerUnavailable: unavailableDays.has(utcToNyDayOfWeek(next.startsAt)),
            }
          : null,
      };
    })
    .filter((activity) => {
      // Caught live: with timeOfDay filtering active, an activity whose only
      // occurrences fell outside the bucket still showed up as a blank card (title +
      // location, no time, no button) — confusing, and defeats the point of filtering.
      // Without an active timeOfDay filter, a bare activity with nothing scheduled in
      // the window is legitimate to show (pre-existing behavior) — only exclude it when
      // the filter is what caused the miss.
      if (filters?.timeOfDay && activity.nextOccurrence === null) return false;
      return true;
    })
    .sort((a, b) => {
      // Interest matches first; within each group, soonest next occurrence first
      // (activities with nothing scheduled in the window sort last). Purely ordering —
      // nothing here removes an activity from the list.
      if (a.matchesInterest !== b.matchesInterest) return a.matchesInterest ? -1 : 1;
      if (!a.nextOccurrence && !b.nextOccurrence) return 0;
      if (!a.nextOccurrence) return 1;
      if (!b.nextOccurrence) return -1;
      return a.nextOccurrence.startsAt.getTime() - b.nextOccurrence.startsAt.getTime();
    });
}
