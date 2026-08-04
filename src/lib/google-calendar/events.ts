import { calendarClientFor } from "@/lib/google-calendar/client";
import { classifyCalendarError } from "@/lib/google-calendar/errors";
import { callWithRetry } from "@/lib/google-calendar/orchestration";

export type CalendarEventInput = {
  summary: string;
  location?: string;
  startDateTime: string; // ISO 8601
  endDateTime: string; // ISO 8601
};

export async function insertEvent(refreshToken: string, event: CalendarEventInput) {
  return callWithRetry(async () => {
    const calendar = calendarClientFor(refreshToken);
    const response = await calendar.events.insert({
      calendarId: "primary",
      requestBody: {
        summary: event.summary,
        location: event.location,
        start: { dateTime: event.startDateTime },
        end: { dateTime: event.endDateTime },
      },
    });
    return response.data;
  });
}

// 404 (event already gone, e.g. deleted manually in Google Calendar) is treated as
// success — deletes are idempotent by design.
export async function deleteEvent(refreshToken: string, gcalEventId: string): Promise<void> {
  try {
    await callWithRetry(async () => {
      const calendar = calendarClientFor(refreshToken);
      await calendar.events.delete({ calendarId: "primary", eventId: gcalEventId });
    });
  } catch (error) {
    if (classifyCalendarError(error) === "NOT_FOUND") return;
    throw error;
  }
}
