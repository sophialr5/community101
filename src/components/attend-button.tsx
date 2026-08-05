"use client";

import { useState, useTransition } from "react";
import { apiClient, ApiError } from "@/lib/api-client";

export function AttendButton({
  occurrenceId,
  attendanceId,
  attending,
  onChange,
}: {
  occurrenceId: string;
  attendanceId: string | null;
  attending: boolean;
  onChange?: () => void;
}) {
  const [isAttending, setIsAttending] = useState(attending);
  const [currentAttendanceId, setCurrentAttendanceId] = useState(attendanceId);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    setError(null);
    startTransition(async () => {
      try {
        if (isAttending && currentAttendanceId) {
          await apiClient.deleteAttendance(currentAttendanceId);
          setIsAttending(false);
          setCurrentAttendanceId(null);
        } else {
          const created = await apiClient.createAttendance({ occurrenceId });
          setIsAttending(true);
          setCurrentAttendanceId(created.id);
        }
        onChange?.();
      } catch (err) {
        // architecture.md: one generic message, not per-error-type copy — the
        // fail-soft calendar path means marking "I'm in" itself basically never
        // fails, so a real error here is worth surfacing plainly.
        setError(err instanceof ApiError ? err.message : "Something went wrong — try again");
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
          isAttending
            ? "border border-black/15 text-foreground dark:border-white/20"
            : "bg-foreground text-background"
        }`}
      >
        {isAttending ? "I'm in ✓" : "I'm in"}
      </button>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
