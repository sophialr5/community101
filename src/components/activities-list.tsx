"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import useSWR from "swr";
import { apiClient, ApiError } from "@/lib/api-client";
import { AttendButton } from "@/components/attend-button";
import type { listActivities } from "@/lib/api/handlers/activities";

type Activities = Awaited<ReturnType<typeof listActivities>>;

// Server Component renders the initial list; this Client Component takes over polling
// (~15s, per build-tracker.md Phase 7). SWR's refreshWhenHidden defaults to false, so
// polling already pauses when the tab isn't focused — no extra visibilitychange code.
// Combines the list with the link-import form (rather than two separate components,
// same reasoning as FeedSection) so a successful import can trigger an immediate
// refresh instead of waiting for the next poll.
export function ActivitiesList({ communityId, initialData }: { communityId: string; initialData: Activities }) {
  const { data, mutate } = useSWR(["activities", communityId], () => apiClient.listActivities({ communityId }), {
    fallbackData: initialData,
    refreshInterval: 15000,
  });

  const activities = data ?? initialData;

  return (
    <div className="flex flex-col">
      <ImportLinkForm communityId={communityId} onImported={() => mutate()} />
      {activities.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-zinc-500">No activities yet.</p>
      ) : (
        <ActivitiesListItems activities={activities} onChange={() => mutate()} />
      )}
    </div>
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
        <li key={activity.id} className="rounded-2xl border border-black/10 p-4 dark:border-white/10">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              {activity.nextOccurrence ? (
                <Link href={`/occurrences/${activity.nextOccurrence.id}`} className="font-medium">
                  {activity.title}
                </Link>
              ) : (
                <span className="font-medium">{activity.title}</span>
              )}
              <p className="text-sm text-zinc-500">{activity.location}</p>
              {activity.nextOccurrence && (
                <p className="text-xs text-zinc-500">{formatOccurrenceTime(activity.nextOccurrence.startsAt)}</p>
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
            <p className="mt-2 text-xs text-zinc-500">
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
      <button type="button" onClick={() => setOpen(true)} className="mx-4 mt-3 self-start text-sm underline">
        + Add event from a link
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mx-4 mt-3 flex flex-col gap-2 rounded-xl border border-black/10 p-3 dark:border-white/10"
    >
      <label className="text-xs font-medium text-zinc-500">
        Paste a link to an event (Luma, Partiful, Eventbrite, anywhere)
      </label>
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://..."
        className="rounded-lg border border-black/15 px-3 py-2 text-sm dark:border-white/20 dark:bg-transparent"
      />
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending || !url.trim()}
          className="rounded-full bg-foreground px-4 py-1.5 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Adding…" : "Add"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm underline">
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {success && <p className="text-xs text-green-600 dark:text-green-400">{success}</p>}
    </form>
  );
}
