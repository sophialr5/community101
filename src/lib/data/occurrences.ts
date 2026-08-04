import { prisma } from "@/lib/prisma";
import { PUBLIC_USER_SELECT } from "@/lib/data/public-user-select";

// Occurrence detail Server Component; GET /api/occurrences/:id polling.
// Full attendee list, unlike the lean preview in getActivitiesForCommunity —
// a detail view needs everyone, not just a count + a few avatars.
export function getOccurrenceWithAttendance(occurrenceId: string) {
  return prisma.occurrence.findUnique({
    where: { id: occurrenceId },
    include: {
      activity: true,
      attendances: {
        include: { user: { select: PUBLIC_USER_SELECT } },
      },
    },
  });
}
