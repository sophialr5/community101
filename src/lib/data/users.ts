import { prisma } from "@/lib/prisma";

// Profile tab Server Component. Filters/sorts on Occurrence.startsAt (the precise
// event time), not Occurrence.date (date-only, midnight UTC) — using `date` here would
// wrongly drop "later today" occurrences the moment any time today has passed.
export function getUpcomingAttendanceForUser(userId: string) {
  return prisma.attendance.findMany({
    where: { userId, occurrence: { startsAt: { gte: new Date() } } },
    orderBy: { occurrence: { startsAt: "asc" } },
    include: {
      occurrence: { include: { activity: true } },
    },
  });
}
