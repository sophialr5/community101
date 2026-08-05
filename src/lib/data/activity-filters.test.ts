import { describe, expect, it } from "vitest";
import { resolveDateRangePreset, matchesTimeOfDayBucket } from "@/lib/data/activity-filters";

function utcDate(iso: string): Date {
  return new Date(iso);
}

describe("resolveDateRangePreset", () => {
  it("TODAY resolves to just today", () => {
    const now = utcDate("2026-08-05T15:00:00Z"); // a Wednesday
    const { from, to } = resolveDateRangePreset("TODAY", now);
    expect(from.toISOString()).toBe("2026-08-05T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-05T00:00:00.000Z");
  });

  it("THIS_WEEK resolves through the upcoming Saturday", () => {
    const now = utcDate("2026-08-05T15:00:00Z"); // Wednesday
    const { from, to } = resolveDateRangePreset("THIS_WEEK", now);
    expect(from.toISOString()).toBe("2026-08-05T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-08T00:00:00.000Z"); // that Saturday
  });

  it("THIS_WEEKEND resolves to the upcoming Sat+Sun when today is a weekday", () => {
    const now = utcDate("2026-08-05T15:00:00Z"); // Wednesday
    const { from, to } = resolveDateRangePreset("THIS_WEEKEND", now);
    expect(from.toISOString()).toBe("2026-08-08T00:00:00.000Z"); // Saturday
    expect(to.toISOString()).toBe("2026-08-09T00:00:00.000Z"); // Sunday
  });

  it("THIS_WEEKEND includes today when today is already Saturday", () => {
    const now = utcDate("2026-08-08T15:00:00Z"); // Saturday
    const { from, to } = resolveDateRangePreset("THIS_WEEKEND", now);
    expect(from.toISOString()).toBe("2026-08-08T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-09T00:00:00.000Z");
  });

  it("THIS_WEEKEND is just today when today is already Sunday", () => {
    const now = utcDate("2026-08-09T15:00:00Z"); // Sunday
    const { from, to } = resolveDateRangePreset("THIS_WEEKEND", now);
    expect(from.toISOString()).toBe("2026-08-09T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-08-09T00:00:00.000Z");
  });

  it("ALL_UPCOMING resolves to a bounded 90-day window, not unbounded", () => {
    const now = utcDate("2026-08-05T15:00:00Z");
    const { from, to } = resolveDateRangePreset("ALL_UPCOMING", now);
    const days = (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24);
    expect(days).toBe(90);
  });

  it("defaults to the existing 14-day window when no preset is given", () => {
    const now = utcDate("2026-08-05T15:00:00Z");
    const { from, to } = resolveDateRangePreset(undefined, now);
    const days = (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24);
    expect(days).toBe(14);
  });
});

describe("matchesTimeOfDayBucket", () => {
  it("returns true for everything when no bucket is given", () => {
    expect(matchesTimeOfDayBucket(utcDate("2026-08-05T03:00:00Z"), undefined)).toBe(true);
  });

  it("buckets an 11am NY event as MORNING, not AFTERNOON", () => {
    // 11am NY = 15:00 UTC (fixed EDT offset)
    const startsAt = utcDate("2026-08-05T15:00:00Z");
    expect(matchesTimeOfDayBucket(startsAt, "MORNING")).toBe(true);
    expect(matchesTimeOfDayBucket(startsAt, "AFTERNOON")).toBe(false);
  });

  it("buckets a 2pm NY event as AFTERNOON", () => {
    // 2pm NY = 18:00 UTC
    const startsAt = utcDate("2026-08-05T18:00:00Z");
    expect(matchesTimeOfDayBucket(startsAt, "AFTERNOON")).toBe(true);
    expect(matchesTimeOfDayBucket(startsAt, "MORNING")).toBe(false);
    expect(matchesTimeOfDayBucket(startsAt, "EVENING")).toBe(false);
  });

  it("buckets a 7pm NY event as EVENING", () => {
    // 7pm NY = 23:00 UTC
    const startsAt = utcDate("2026-08-05T23:00:00Z");
    expect(matchesTimeOfDayBucket(startsAt, "EVENING")).toBe(true);
    expect(matchesTimeOfDayBucket(startsAt, "AFTERNOON")).toBe(false);
  });
});
