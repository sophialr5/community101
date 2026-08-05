import { utcToNyHour } from "@/lib/timezone";

// Each filter (category, date range, time of day) is independent and additive — to add
// one more later: add its value list here, a resolve/match function here, one more
// optional field on ActivitiesQueryInput (schemas.ts), and one more `where`/filter
// branch in getActivitiesForCommunity (activities.ts). Not a generic plugin framework
// on purpose — three small, well-isolated touch points is enough "adjustable" for a
// pilot-scale filter set, without building machinery nothing needs yet.

export const DATE_RANGE_PRESETS = ["TODAY", "THIS_WEEK", "THIS_WEEKEND", "ALL_UPCOMING"] as const;
export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number];

export const DATE_RANGE_LABELS: Record<DateRangePreset, string> = {
  TODAY: "Today",
  THIS_WEEK: "This week",
  THIS_WEEKEND: "This weekend",
  ALL_UPCOMING: "All upcoming",
};

export const TIME_OF_DAY_BUCKETS = ["MORNING", "AFTERNOON", "EVENING"] as const;
export type TimeOfDayBucket = (typeof TIME_OF_DAY_BUCKETS)[number];

export const TIME_OF_DAY_LABELS: Record<TimeOfDayBucket, string> = {
  MORNING: "Morning",
  AFTERNOON: "Afternoon",
  EVENING: "Evening",
};

const DEFAULT_UPCOMING_WINDOW_DAYS = 14; // matches the existing default elsewhere
const ALL_UPCOMING_WINDOW_DAYS = 90; // bounded, not unbounded — architecture.md Data access

function startOfUtcDay(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

// Resolves a preset (or no preset, the existing default) to a concrete { from, to }
// bound for getActivitiesForCommunity's existing date-range param.
export function resolveDateRangePreset(preset: DateRangePreset | undefined, now: Date = new Date()): { from: Date; to: Date } {
  const today = startOfUtcDay(now);

  switch (preset) {
    case "TODAY":
      return { from: today, to: today };
    case "THIS_WEEK": {
      const daysUntilSaturday = 6 - today.getUTCDay(); // JS: 0=Sun..6=Sat
      return { from: today, to: addDays(today, Math.max(daysUntilSaturday, 0)) };
    }
    case "THIS_WEEKEND": {
      const dayOfWeek = today.getUTCDay();
      if (dayOfWeek === 6) return { from: today, to: addDays(today, 1) }; // today is Saturday
      if (dayOfWeek === 0) return { from: today, to: today }; // today is Sunday, Saturday already passed
      const daysUntilSaturday = 6 - dayOfWeek;
      const saturday = addDays(today, daysUntilSaturday);
      return { from: saturday, to: addDays(saturday, 1) };
    }
    case "ALL_UPCOMING":
      return { from: today, to: addDays(today, ALL_UPCOMING_WINDOW_DAYS) };
    default:
      return { from: today, to: addDays(today, DEFAULT_UPCOMING_WINDOW_DAYS) };
  }
}

export function matchesTimeOfDayBucket(startsAt: Date, bucket: TimeOfDayBucket | undefined): boolean {
  if (!bucket) return true;
  const hour = utcToNyHour(startsAt);
  if (bucket === "MORNING") return hour < 12;
  if (bucket === "AFTERNOON") return hour >= 12 && hour < 17;
  return hour >= 17; // EVENING
}
