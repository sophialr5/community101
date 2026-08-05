import { prisma } from "@/lib/prisma";
import { nyWallClockToUtc } from "@/lib/timezone";

// For every WEEKLY Activity, ensure the next ~2 weeks have Occurrence rows — the same
// bound getActivitiesForCommunity uses by default (architecture.md Scheduled jobs).
// Idempotent via the (activityId, date) unique constraint, so running this daily never
// creates duplicates for a date that's already generated.
export async function generateUpcomingOccurrences(daysAhead = 14) {
  const activities = await prisma.activity.findMany({
    where: { recurrence: "WEEKLY", dayOfWeek: { not: null } },
  });

  let activitiesMissingStartTime = 0;
  let occurrencesEnsured = 0;

  for (const activity of activities) {
    if (!activity.defaultStartTime) {
      activitiesMissingStartTime++;
      continue; // no canonical time to generate from — nothing safe to do
    }

    for (const date of upcomingDatesForDayOfWeek(activity.dayOfWeek as number, daysAhead)) {
      const startsAt = nyWallClockToUtc(date, activity.defaultStartTime);
      await prisma.occurrence.upsert({
        where: { activityId_date: { activityId: activity.id, date } },
        update: {},
        create: { activityId: activity.id, date, startsAt },
      });
      occurrencesEnsured++;
    }
  }

  return { activitiesProcessed: activities.length, activitiesMissingStartTime, occurrencesEnsured };
}

function upcomingDatesForDayOfWeek(dayOfWeek: number, daysAhead: number): Date[] {
  const dates: Date[] = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  for (let i = 0; i <= daysAhead; i++) {
    const candidate = new Date(today);
    candidate.setUTCDate(candidate.getUTCDate() + i);
    if (candidate.getUTCDay() === dayOfWeek) {
      dates.push(candidate);
    }
  }
  return dates;
}
