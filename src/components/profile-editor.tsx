"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABELS } from "@/lib/activity-categories";
import type { ActivityCategory } from "@/generated/prisma/enums";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Drives the Activities tab's two passive signals (architecture.md Data access):
// interests sort/highlight matching Activities, availability dims (never hides) days
// marked unavailable. Each chip saves immediately on click, same "no separate save
// button" pattern as AttendButton — there's nothing here risky enough to need a
// confirm step, unlike organizer edit/delete actions.
export function ProfileEditor({
  initialInterests,
  initialUnavailableDays,
}: {
  initialInterests: ActivityCategory[];
  initialUnavailableDays: number[];
}) {
  const [interests, setInterests] = useState(new Set(initialInterests));
  const [unavailableDays, setUnavailableDays] = useState(new Set(initialUnavailableDays));

  function toggleInterest(category: ActivityCategory) {
    const next = new Set(interests);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    setInterests(next);
    apiClient.patchProfile({ interestedCategories: Array.from(next) });
  }

  function toggleDay(dayOfWeek: number) {
    const next = new Set(unavailableDays);
    const willBeUnavailable = !next.has(dayOfWeek);
    if (willBeUnavailable) next.add(dayOfWeek);
    else next.delete(dayOfWeek);
    setUnavailableDays(next);
    apiClient.patchProfile({ availability: [{ dayOfWeek, isOpen: !willBeUnavailable }] });
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Interests</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Activities matching these are highlighted on the Activities tab.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {ACTIVITY_CATEGORIES.map((category) => (
            <Chip key={category} active={interests.has(category)} onClick={() => toggleInterest(category)}>
              {ACTIVITY_CATEGORY_LABELS[category]}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Availability</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Days you&apos;re not free are dimmed, not hidden, on the Activities tab — friends&apos; plans still show.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {DAY_LABELS.map((label, dayOfWeek) => (
            <Chip key={dayOfWeek} active={!unavailableDays.has(dayOfWeek)} onClick={() => toggleDay(dayOfWeek)}>
              {label}
            </Chip>
          ))}
        </div>
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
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
