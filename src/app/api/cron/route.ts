import { NextResponse } from "next/server";
import { generateUpcomingOccurrences } from "@/lib/cron/generate-occurrences";
import { retryFailedAttendances } from "@/lib/cron/retry-failed-attendance";

// Checked via a secret header, not public (architecture.md Scheduled jobs). Vercel
// Cron automatically sends `Authorization: Bearer $CRON_SECRET` on triggered requests
// once CRON_SECRET is set as a project env var — this is Vercel's own convention, not
// something configured in this file.
//
// Eventbrite cache refresh isn't wired in here yet — see build-tracker.md Phase 8.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Not authorized" } }, { status: 401 });
  }

  const [occurrences, attendanceRetry] = await Promise.all([
    generateUpcomingOccurrences(),
    retryFailedAttendances(),
  ]);

  return NextResponse.json({ data: { occurrences, attendanceRetry } });
}
