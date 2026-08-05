"use client";

import Link from "next/link";
import useSWR from "swr";
import { apiClient } from "@/lib/api-client";
import { AttendButton } from "@/components/attend-button";
import type { listActivities } from "@/lib/api/handlers/activities";

type Activities = Awaited<ReturnType<typeof listActivities>>;

// Server Component renders the initial list; this Client Component takes over polling
// (~15s, per build-tracker.md Phase 7). SWR's refreshWhenHidden defaults to false, so
// polling already pauses when the tab isn't focused — no extra visibilitychange code.
export function ActivitiesList({ communityId, initialData }: { communityId: string; initialData: Activities }) {
  const { data, mutate } = useSWR(["activities", communityId], () => apiClient.listActivities({ communityId }), {
    fallbackData: initialData,
    refreshInterval: 15000,
  });

  const activities = data ?? initialData;

  if (activities.length === 0) {
    return <p className="px-4 py-8 text-center text-sm text-zinc-500">No activities yet.</p>;
  }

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
                onChange={() => mutate()}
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
