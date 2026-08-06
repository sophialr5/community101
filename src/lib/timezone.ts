// NYC-scoped for the pilot (mvp-spec is explicitly NYC-based). Converts a "HH:mm"
// wall-clock time in America/New_York, for a given calendar date, into a UTC Date.
//
// KNOWN LIMITATION: uses a fixed UTC-4 (EDT) offset, not real IANA timezone rules —
// correct for the pilot's Aug-Oct 2026 window, but will be off by an hour once DST
// ends (~Nov 2, 2026) until it starts again (~Mar 2027). Revisit with a real timezone
// library (e.g. date-fns-tz) before then; not worth the dependency for a short-window
// pilot MVP, per this project's "boring for a solo build" bias elsewhere.
const FIXED_NY_UTC_OFFSET_HOURS = 4;

export function nyWallClockToUtc(date: Date, timeHHmm: string): Date {
  const [hours, minutes] = timeHHmm.split(":").map(Number);
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hours + FIXED_NY_UTC_OFFSET_HOURS, minutes)
  );
}

// The reverse — given a UTC instant, what hour is it in NY (wall-clock)? Used for
// time-of-day filtering (activity-filters.ts). Same fixed-offset limitation as above.
export function utcToNyHour(utc: Date): number {
  return (utc.getUTCHours() - FIXED_NY_UTC_OFFSET_HOURS + 24) % 24;
}

// Given a UTC instant, what day of week is it in NY (0 = Sunday .. 6 = Saturday)? Used
// for matching an Occurrence against a viewer's day-of-week Availability. Subtracting
// the fixed offset can roll the date back a day (e.g. 2am UTC is still "yesterday
// evening" in NY) — computed via a shifted Date rather than re-deriving by hand, so the
// month/year boundary cases fall out for free. Same fixed-offset DST limitation as above.
export function utcToNyDayOfWeek(utc: Date): number {
  const shifted = new Date(utc.getTime() - FIXED_NY_UTC_OFFSET_HOURS * 60 * 60 * 1000);
  return shifted.getUTCDay();
}
