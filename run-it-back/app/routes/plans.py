"""Plans: start a hangout with a few connections and find a time.

The creator picks connections, a date window, a length and an answer
deadline. The app turns the window into candidate times, and each person
ticks the ones they can make. Voting and locking the final time come next.

A plan link (/p/{share_token}) can be pasted into iMessage. Its preview
shows only "Maya invited you to plan a hangout": never other names or times.
"""

from datetime import UTC, date, datetime, time, timedelta
from itertools import groupby
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.auth import OptionalUser, UserWithProfile
from app.backends import NotAllowed, NotFound, PlanError, get_backend
from app.config import get_settings
from app.plans import (
    BUDGET_CHOICES,
    DURATION_CHOICES,
    MAX_WINDOW_DAYS,
    WHEN_CHOICES,
    candidate_slots,
)
from app.templating import templates

router = APIRouter()

DEFAULT_DEADLINE = timedelta(hours=48)
DEFAULT_WINDOW_DAYS = 14

PLAN_PROBLEMS = {
    "invitee_count": "Pick 1 to 7 connections.",
    "deadline_passed": "The answer deadline has to be in the future.",
    "slot_count": "There are no times to pick from in that window.",
    "slots_before_deadline": "The window has to start after the answer deadline.",
    "not_a_connection": "You can only invite your connections.",
}


def _tz() -> ZoneInfo:
    return ZoneInfo(get_settings().app_timezone)


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Not found")


@router.get("/plans", response_class=HTMLResponse)
def my_plans(request: Request, user: UserWithProfile):
    plans = get_backend().my_plans(user.access_token, user.id)
    return templates.TemplateResponse(request, "plans.html", {"plans": plans, "me": user.id})


def _defaults() -> dict:
    deadline = (datetime.now(_tz()) + DEFAULT_DEADLINE).replace(minute=0, second=0, microsecond=0)
    start = deadline.date() + timedelta(days=1)
    return {
        "title": "",
        "invitees": [],
        "when": "both",
        "window_start": start.isoformat(),
        "window_end": (start + timedelta(days=DEFAULT_WINDOW_DAYS - 1)).isoformat(),
        "duration_min": 120,
        "vibe": "",
        "budget": None,
        "deadline_day": deadline.date().isoformat(),
        "deadline_time": deadline.strftime("%H:%M"),
    }


def _form(request: Request, user, form: dict, errors=None, status_code: int = 200):
    connections = get_backend().inbox(user.access_token, user.id)
    return templates.TemplateResponse(
        request,
        "plan_new.html",
        {
            "connections": sorted(connections, key=lambda c: c.other_name),
            "form": form,
            "errors": errors or [],
            "when_choices": WHEN_CHOICES,
            "duration_choices": DURATION_CHOICES,
            "budget_choices": BUDGET_CHOICES,
        },
        status_code=status_code,
    )


@router.get("/plans/new", response_class=HTMLResponse)
def new_plan(request: Request, user: UserWithProfile):
    form = _defaults()
    picked = request.query_params.get("with")
    if picked:
        form["invitees"] = [picked]
    return _form(request, user, form)


@router.post("/plans/new")
def create_plan(
    request: Request,
    user: UserWithProfile,
    title: Annotated[str, Form()],
    window_start: Annotated[str, Form()],
    window_end: Annotated[str, Form()],
    deadline_day: Annotated[str, Form()],
    deadline_time: Annotated[str, Form()],
    when: Annotated[str, Form()] = "both",
    duration_min: Annotated[int, Form()] = 120,
    vibe: Annotated[str, Form()] = "",
    budget: Annotated[str, Form()] = "",  # "" for any, else a level from BUDGET_CHOICES
    invitees: Annotated[list[str] | None, Form()] = None,
):
    form = {
        "title": title.strip(),
        "invitees": invitees or [],
        "when": when,
        "window_start": window_start,
        "window_end": window_end,
        "duration_min": duration_min,
        "vibe": vibe.strip(),
        "budget": int(budget) if budget.isdigit() else None,
        "deadline_day": deadline_day,
        "deadline_time": deadline_time,
    }
    errors = []
    if not 1 <= len(form["title"]) <= 80:
        errors.append("Give the plan a name (up to 80 characters).")
    if not 1 <= len(form["invitees"]) <= 7:
        errors.append("Pick 1 to 7 connections.")
    if when not in WHEN_CHOICES or duration_min not in DURATION_CHOICES:
        errors.append("Pick when and for how long.")
    if len(form["vibe"]) > 60:
        errors.append("Keep the vibe under 60 characters.")
    if budget and form["budget"] not in BUDGET_CHOICES:
        errors.append("Pick a budget.")
    try:
        start, end = date.fromisoformat(window_start), date.fromisoformat(window_end)
        deadline = datetime.combine(
            date.fromisoformat(deadline_day), time.fromisoformat(deadline_time), _tz()
        )
    except ValueError:
        errors.append("Check the dates.")
        return _form(request, user, form, errors, 400)
    if end < start or (end - start).days >= MAX_WINDOW_DAYS:
        errors.append(f"The window can be 1 to {MAX_WINDOW_DAYS} days.")
    if deadline <= datetime.now(UTC):
        errors.append("The answer deadline has to be in the future.")
    slots = [s for s in candidate_slots(start, end, when, _tz()) if s > deadline]
    if not errors and not slots:
        errors.append("There are no times after the answer deadline in that window.")
    if errors:
        return _form(request, user, form, errors, 400)

    try:
        plan = get_backend().create_plan(
            user.access_token,
            user.id,
            form["title"],
            form["invitees"],
            start,
            end,
            duration_min,
            form["vibe"] or None,
            form["budget"],
            deadline,
            slots,
        )
    except (PlanError, NotAllowed) as error:
        message = PLAN_PROBLEMS.get(str(error), "Something went wrong. Try again.")
        return _form(request, user, form, [message], 400)
    return RedirectResponse(f"/p/{plan.share_token}?started=1", status_code=303)


def _preview(request: Request, share_token: str, status_code: int, private: bool = False):
    creator = get_backend().plan_preview(share_token)
    return templates.TemplateResponse(
        request,
        "plan_preview.html",
        {"creator": creator, "share_token": share_token, "private": private},
        status_code=status_code,
    )


@router.get("/p/{share_token}", response_class=HTMLResponse)
def plan_page(request: Request, share_token: str, user: OptionalUser, saved: str | None = None):
    if user is None:
        # Signed out, which is how iMessage fetches the preview.
        return _preview(request, share_token, 200)
    backend = get_backend()
    try:
        plan = backend.get_plan(user.access_token, user.id, share_token)
    except NotFound:
        return _preview(request, share_token, 404, private=True)

    progress = backend.plan_progress(user.access_token, user.id, plan.id)
    tz = _tz()
    days = [
        (day, list(slots))
        for day, slots in groupby(progress.slots, key=lambda s: s.starts_at.astimezone(tz).date())
    ]
    # The backend leaves counts out until 2 people and half the group have
    # answered, since a count of 1 would give away one person's picks.
    show_counts = any(s.can_count is not None for s in progress.slots)
    top = sorted(
        (s for s in progress.slots if s.can_count), key=lambda s: (-s.can_count, s.starts_at)
    )[:3]
    return templates.TemplateResponse(
        request,
        "plan.html",
        {
            "plan": plan,
            "people": backend.plan_people(user.access_token, user.id, plan.id),
            "progress": progress,
            "days": days,
            "top": top if show_counts else [],
            "show_counts": show_counts,
            "mine": backend.my_answers(user.access_token, user.id, plan.id),
            "me": user.id,
            "saved": saved,
            "started": request.query_params.get("started"),
            "share_url": f"{get_settings().app_base_url.rstrip('/')}/p/{plan.share_token}",
            "duration_label": DURATION_CHOICES.get(plan.duration_min, f"{plan.duration_min} min"),
            "budget_label": BUDGET_CHOICES.get(plan.budget),
        },
    )


@router.post("/p/{share_token}/answers")
def save_answers(
    share_token: str,
    user: UserWithProfile,
    slot: Annotated[list[str] | None, Form()] = None,
):
    backend = get_backend()
    try:
        plan = backend.get_plan(user.access_token, user.id, share_token)
        progress = backend.plan_progress(user.access_token, user.id, plan.id)
        valid = {s.id for s in progress.slots}
        backend.save_answers(
            user.access_token, user.id, plan.id, [s for s in slot or [] if s in valid]
        )
    except (NotFound, NotAllowed):
        raise _not_found() from None
    except PlanError:
        return RedirectResponse(f"/p/{share_token}?saved=closed", status_code=303)
    return RedirectResponse(f"/p/{share_token}?saved=1", status_code=303)
