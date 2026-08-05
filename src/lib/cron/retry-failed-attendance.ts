import { getFailedAttendances, markAttendanceSynced, markAttendanceFailed } from "@/lib/data/attendance";
import { insertEvent } from "@/lib/google-calendar/events";

// Sweeps calendar_sync_status = FAILED rows and retries the calendar insert once
// (architecture.md Retry & reconnect). A second failure just leaves the row FAILED —
// the reconnect banner (Phase 9) is what surfaces that to the user, not this job.
export async function retryFailedAttendances() {
  const failed = await getFailedAttendances();
  let retried = 0;
  let stillFailed = 0;

  for (const attendance of failed) {
    const googleAccount = attendance.user.accounts[0];
    if (!googleAccount?.refresh_token) {
      stillFailed++;
      continue;
    }

    try {
      const event = await insertEvent(googleAccount.refresh_token, {
        summary: attendance.occurrence.activity.title,
        location: attendance.occurrence.locationOverride ?? attendance.occurrence.activity.location,
        startDateTime: attendance.occurrence.startsAt.toISOString(),
        endDateTime: new Date(attendance.occurrence.startsAt.getTime() + 60 * 60 * 1000).toISOString(),
      });
      if (!event.id) throw new Error("Google did not return an event id");
      await markAttendanceSynced(attendance.id, event.id);
      retried++;
    } catch {
      // Revoked vs. transient only matters for the reconnect banner (Phase 9), not
      // for this sweep's own behavior — either way it stays FAILED for today.
      await markAttendanceFailed(attendance.id);
      stillFailed++;
    }
  }

  return { attempted: failed.length, retried, stillFailed };
}
