"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import useSWR from "swr";
import { apiClient, ApiError } from "@/lib/api-client";
import { AttendButton } from "@/components/attend-button";
import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABELS } from "@/lib/activity-categories";
import {
  DATE_RANGE_PRESETS,
  DATE_RANGE_LABELS,
  TIME_OF_DAY_BUCKETS,
  TIME_OF_DAY_LABELS,
  type DateRangePreset,
  type TimeOfDayBucket,
} from "@/lib/data/activity-filters";
import type { ActivityCategory } from "@/generated/prisma/enums";
import type { listActivities } from "@/lib/api/handlers/activities";

type Activities = Awaited<ReturnType<typeof listActivities>>;

type Filters = {
  category?: ActivityCategory;
  dateRange?: DateRangePreset;
  timeOfDay?: TimeOfDayBucket;
};

// Server Component renders the initial list; this Client Component takes over polling
// (~15s, per build-tracker.md Phase 7). SWR's refreshWhenHidden defaults to false, so
// polling already pauses when the tab isn't focused — no extra visibilitychange code.
// Combines the list with the link-import form and the filter bar (rather than several
// separate components, same reasoning as FeedSection) so everything shares one SWR
// instance and a successful import can trigger an immediate refresh.
export function ActivitiesList({ communityId, initialData }: { communityId: string; initialData: Activities }) {
  const [filters, setFilters] = useState<Filters>({});

  const { data, mutate } = useSWR(
    ["activities", communityId, filters],
    () => apiClient.listActivities({ communityId, ...filters }),
    {
      // Filtered views don't have server-rendered initial data — only the unfiltered
      // default does. Passing initialData as fallback for every filter combo would
      // flash the wrong (unfiltered) list for a moment before the real request lands.
      fallbackData: Object.keys(filters).length === 0 ? initialData : undefined,
      refreshInterval: 15000,
    }
  );

  const activities = data ?? (Object.keys(filters).length === 0 ? initialData : []);

  return (
    <div className="flex flex-col">
      <ImportLinkForm communityId={communityId} onImported={() => mutate()} />
      <FilterBar filters={filters} onChange={setFilters} />
      {activities.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {Object.keys(filters).length === 0 ? "No activities yet." : "Nothing matches these filters."}
        </p>
      ) : (
        <ActivitiesListItems activities={activities} onChange={() => mutate()} />
      )}
    </div>
  );
}

// Each row is an independent, single-select filter — clicking a selected chip again
// clears it. Extending this later (a 4th filter) means one more row here plus the
// corresponding field already threaded through Filters/schemas.ts/activities.ts.
function FilterBar({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  function toggle<K extends keyof Filters>(key: K, value: Filters[K]) {
    onChange({ ...filters, [key]: filters[key] === value ? undefined : value });
  }

  return (
    <div className="flex flex-col gap-2 px-4 pb-3">
      <div className="flex flex-wrap gap-2">
        {ACTIVITY_CATEGORIES.map((value) => (
          <FilterChip key={value} active={filters.category === value} onClick={() => toggle("category", value)}>
            {ACTIVITY_CATEGORY_LABELS[value]}
          </FilterChip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {DATE_RANGE_PRESETS.map((value) => (
          <FilterChip key={value} active={filters.dateRange === value} onClick={() => toggle("dateRange", value)}>
            {DATE_RANGE_LABELS[value]}
          </FilterChip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {TIME_OF_DAY_BUCKETS.map((value) => (
          <FilterChip key={value} active={filters.timeOfDay === value} onClick={() => toggle("timeOfDay", value)}>
            {TIME_OF_DAY_LABELS[value]}
          </FilterChip>
        ))}
      </div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
        active ? "bg-primary text-primary-foreground" : "border border-border text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function ActivitiesListItems({
  activities,
  onChange,
}: {
  activities: Activities;
  onChange: () => void;
}) {
  return (
    <ul className="flex flex-col gap-3 px-4 py-4">
      {activities.map((activity) => (
        <li
          key={activity.id}
          className={`rounded-3xl border border-border bg-card p-5 shadow-sm transition-opacity ${
            activity.nextOccurrence?.viewerUnavailable ? "opacity-50" : ""
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              {activity.matchesInterest && (
                <span className="text-xs font-medium tracking-wide text-primary">★ Matches your interests</span>
              )}
              {activity.nextOccurrence ? (
                <Link href={`/occurrences/${activity.nextOccurrence.id}`} className="font-medium">
                  {activity.title}
                </Link>
              ) : (
                <span className="font-medium">{activity.title}</span>
              )}
              <p className="text-sm text-muted-foreground">{activity.location}</p>
              {activity.nextOccurrence && (
                <p className="text-xs text-muted-foreground">
                  {formatOccurrenceTime(activity.nextOccurrence.startsAt)}
                  {activity.nextOccurrence.viewerUnavailable && " · you're marked unavailable"}
                </p>
              )}
            </div>
            {activity.nextOccurrence && (
              <AttendButton
                occurrenceId={activity.nextOccurrence.id}
                attendanceId={activity.nextOccurrence.viewerAttendanceId}
                attending={activity.nextOccurrence.viewerIsAttending ?? false}
                onChange={onChange}
              />
            )}
          </div>
          {activity.nextOccurrence && activity.nextOccurrence.attendanceCount > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              {activity.nextOccurrence.attendanceCount} going
              {activity.nextOccurrence.attendeePreview.length > 0 &&
                `: ${activity.nextOccurrence.attendeePreview.map((u) => u.name).join(", ")}`}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

// Explicit locale, not the runtime's default — this is a Client Component, and letting
// the locale default differ between server render and client hydration is a real
// hydration-mismatch cause (caught during Phase 7's browser verification pass).
function formatOccurrenceTime(startsAt: Date | string): string {
  return new Date(startsAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// architecture.md "External event import" — paste a link to an event on Luma,
// Partiful, Eventbrite, anywhere; the server fetches that one page and parses its own
// public structured metadata.
function ImportLinkForm({ communityId, onImported }: { communityId: string; onImported?: () => void }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    // The app has no concept of a source platform's actual guest list — importing
    // publishes the page's public preview data (title/date/location) as an Activity
    // visible to everyone in the community, indefinitely, not a one-time private
    // share the way pasting the link into a text thread would be. One explicit
    // checkpoint before that happens, same pattern as delete's confirm step below.
    if (!window.confirm("This event will be visible to everyone in your community. Don't add links to private or invite-only events. Continue?")) {
      return;
    }
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      try {
        const activity = await apiClient.importActivityFromLink({ communityId, url: url.trim() });
        setSuccess(`Added "${activity.title}"`);
        setUrl("");
        onImported?.();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Something went wrong — try again");
      }
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-4 mt-4 self-start text-sm text-primary underline decoration-border underline-offset-2"
      >
        + Add event from a link
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mx-4 mt-4 flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
    >
      <label className="text-xs font-medium text-muted-foreground">
        Paste a link to an event (Luma, Partiful, Eventbrite, anywhere)
      </label>
      <p className="text-xs text-muted-foreground">
        Visible to everyone in your community — not just people invited on the original link. Public events only.
      </p>
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://..."
        className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending || !url.trim()}
          className="rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {pending ? "Adding…" : "Add"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm underline decoration-border underline-offset-2">
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {success && <p className="text-xs text-primary">{success}</p>}
    </form>
  );
}
