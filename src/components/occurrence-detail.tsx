"use client";

import useSWR from "swr";
import { apiClient } from "@/lib/api-client";
import { AttendButton } from "@/components/attend-button";
import { OrganizerControls } from "@/components/organizer-controls";
import type { getOccurrence } from "@/lib/api/handlers/occurrences";

type OccurrenceData = Awaited<ReturnType<typeof getOccurrence>>;

// Polls ~15s per build-tracker.md Phase 7 (paused when the tab isn't focused, via
// SWR's default refreshWhenHidden: false).
export function OccurrenceDetail({
  occurrenceId,
  initialData,
  viewerUserId,
}: {
  occurrenceId: string;
  initialData: OccurrenceData;
  viewerUserId: string;
}) {
  const { data, mutate } = useSWR(["occurrence", occurrenceId], () => apiClient.getOccurrence(occurrenceId), {
    fallbackData: initialData,
    refreshInterval: 15000,
  });

  const occurrence = data ?? initialData;
  if (!occurrence) {
    return <p className="px-4 py-8 text-center text-sm text-muted-foreground">Not found.</p>;
  }

  const viewerAttendance = occurrence.attendances.find((a) => a.userId === viewerUserId);
  const isOrganizer = occurrence.activity.organizerId === viewerUserId;

  return (
    <div className="flex flex-col gap-5 px-4 py-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-medium tracking-tight">{occurrence.activity.title}</h1>
        <p className="text-sm text-muted-foreground">{occurrence.locationOverride ?? occurrence.activity.location}</p>
        <p className="text-sm text-muted-foreground">{formatOccurrenceTime(occurrence.startsAt)}</p>
        {occurrence.status === "CANCELLED" && (
          <p className="mt-1 text-sm font-medium text-destructive">Cancelled</p>
        )}
      </div>

      <AttendButton
        occurrenceId={occurrence.id}
        attendanceId={viewerAttendance?.id ?? null}
        attending={Boolean(viewerAttendance)}
        onChange={() => mutate()}
      />

      {isOrganizer && <OrganizerControls occurrence={occurrence} onChange={() => mutate()} />}

      <div>
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Who&apos;s in ({occurrence.attendances.length})
        </h2>
        <ul className="mt-2 flex flex-col gap-1.5">
          {occurrence.attendances.map((a) => (
            <li key={a.id} className="text-sm">
              {a.user.name}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Explicit locale — see the same note in activities-list.tsx.
function formatOccurrenceTime(startsAt: Date | string): string {
  return new Date(startsAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
