"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api-client";
import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABELS } from "@/lib/activity-categories";
import type { ActivityCategory } from "@/generated/prisma/enums";

// mvp-spec §4: "Only the Activity's organizer can edit weekly details or cancel a
// specific Occurrence" — edit targets the Activity (title/category/location/day),
// cancel targets this specific Occurrence, independently of each other.
export function OrganizerControls({
  occurrence,
  onChange,
}: {
  occurrence: {
    id: string;
    status: string;
    activity: { id: string; title: string; category: ActivityCategory; location: string };
  };
  onChange?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(occurrence.activity.title);
  const [category, setCategory] = useState<ActivityCategory>(occurrence.activity.category);
  const [location, setLocation] = useState(occurrence.activity.location);

  function run(action: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        onChange?.();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Something went wrong — try again");
      }
    });
  }

  function deleteActivity() {
    if (!window.confirm(`Delete "${occurrence.activity.title}" entirely? This can't be undone.`)) return;
    setError(null);
    startTransition(async () => {
      try {
        await apiClient.deleteActivity(occurrence.activity.id);
        router.push("/activities"); // this occurrence no longer exists
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Something went wrong — try again");
      }
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Organizer controls</p>

      <div className="flex flex-wrap gap-4">
        {occurrence.status === "CANCELLED" ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => apiClient.patchOccurrence(occurrence.id, { status: "SCHEDULED" }))}
            className="text-sm text-primary underline decoration-border underline-offset-2 disabled:opacity-50"
          >
            Un-cancel this week
          </button>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => apiClient.patchOccurrence(occurrence.id, { status: "CANCELLED" }))}
            className="text-sm text-destructive underline decoration-border underline-offset-2 disabled:opacity-50"
          >
            Cancel this week (rain, etc.)
          </button>
        )}
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="text-sm text-foreground underline decoration-border underline-offset-2"
        >
          {editing ? "Close edit" : "Edit activity"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={deleteActivity}
          className="text-sm text-destructive underline decoration-border underline-offset-2 disabled:opacity-50"
        >
          Delete activity
        </button>
      </div>

      {editing && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => apiClient.patchActivity(occurrence.activity.id, { title, category, location }));
          }}
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ActivityCategory)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            {ACTIVITY_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {ACTIVITY_CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location"
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={pending}
            className="self-start rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            Save
          </button>
        </form>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
