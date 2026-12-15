"""Turning a plan's rough window into candidate times.

"Next 2 weeks, evenings or weekends" becomes one slot every weekday evening
and a morning, afternoon and evening slot each weekend day. People then tick
the ones they can make. Times are in the club's time zone.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

WHEN_CHOICES = {
    "both": "Evenings and weekends",
    "evenings": "Evenings",
    "weekends": "Weekends",
}
DURATION_CHOICES = {60: "1 hour", 90: "1½ hours", 120: "2 hours", 180: "3 hours"}
# Stored as a level, so plans can be sorted and filtered by cost later.
BUDGET_CHOICES = {0: "Free", 1: "$", 2: "$$", 3: "$$$"}

EVENING = time(18, 30)
WEEKEND_DAYTIME = (time(10, 0), time(14, 0))
MAX_SLOTS = 60
MAX_WINDOW_DAYS = 28


def candidate_slots(start: date, end: date, when: str, tz: ZoneInfo) -> list[datetime]:
    """Start times, soonest first, as timezone-aware datetimes."""
    starts = []
    day = start
    while day <= end and len(starts) < MAX_SLOTS:
        weekend = day.weekday() >= 5
        times = []
        if weekend and when in ("both", "weekends"):
            times.extend(WEEKEND_DAYTIME)
        if when in ("both", "evenings") or (weekend and when == "weekends"):
            times.append(EVENING)
        starts.extend(datetime.combine(day, t, tz) for t in times)
        day += timedelta(days=1)
    return starts[:MAX_SLOTS]
