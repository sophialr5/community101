"""Groups and events: create a group, share its invite link, start today's
event and show its QR code."""

from datetime import UTC, date, datetime, time
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.auth import SignedInUser, UserWithProfile
from app.backends import NotAllowed, NotFound, get_backend
from app.backends.base import CHECK_IN_CLOSES_AFTER
from app.config import get_settings
from app.qr import qr_svg
from app.templating import templates

router = APIRouter()


def _not_found() -> HTTPException:
    # The same answer for "doesn't exist" and "not yours", so links can't be probed.
    return HTTPException(status_code=404, detail="Not found")


@router.get("/groups", response_class=HTMLResponse)
def my_groups(request: Request, user: SignedInUser):
    groups = get_backend().my_groups(user.access_token, user.id)
    return templates.TemplateResponse(request, "groups.html", {"groups": groups})


@router.post("/groups")
def create_group(request: Request, user: UserWithProfile, name: Annotated[str, Form()]):
    name = name.strip()
    if not 1 <= len(name) <= 80:
        groups = get_backend().my_groups(user.access_token, user.id)
        return templates.TemplateResponse(
            request,
            "groups.html",
            {"groups": groups, "error": "Give the group a name (up to 80 characters)."},
            status_code=400,
        )
    group = get_backend().create_group(user.access_token, user.id, name)
    return RedirectResponse(f"/groups/{group.id}", status_code=303)


def _group_page(request: Request, user, group_id: str, status_code: int = 200, **form):
    backend = get_backend()
    try:
        group = backend.get_group(user.access_token, user.id, group_id)
    except NotFound:
        raise _not_found() from None
    events = backend.group_events(user.access_token, user.id, group_id)
    now = datetime.now(ZoneInfo(get_settings().app_timezone))
    return templates.TemplateResponse(
        request,
        "group.html",
        {
            "group": group,
            "events": events,
            "invite_url": f"{get_settings().app_base_url}/g/{group.invite_slug}",
            "default_date": now.date().isoformat(),
            "default_time": now.strftime("%H:00"),
            **form,
        },
        status_code=status_code,
    )


@router.get("/groups/{group_id}", response_class=HTMLResponse)
def group_home(request: Request, group_id: str, user: SignedInUser):
    return _group_page(request, user, group_id)


@router.post("/groups/{group_id}/events")
def start_event(
    request: Request,
    group_id: str,
    user: UserWithProfile,
    title: Annotated[str, Form()],
    day: Annotated[date, Form()],
    start_time: Annotated[time, Form()],
    location: Annotated[str, Form()] = "",
):
    title, location = title.strip(), location.strip()
    if not 1 <= len(title) <= 120 or len(location) > 200:
        raise HTTPException(status_code=400, detail="Add a title (up to 120 characters).")
    starts_at = datetime.combine(day, start_time, ZoneInfo(get_settings().app_timezone))
    if starts_at + CHECK_IN_CLOSES_AFTER < datetime.now(UTC):
        # Nobody could check in any more, so the QR code would be useless.
        return _group_page(
            request,
            user,
            group_id,
            400,
            event_error="Check-in closes 3 hours after the start, so pick a later start time.",
        )
    try:
        event = get_backend().start_event(
            user.access_token, user.id, group_id, title, starts_at, location or None
        )
    except NotAllowed:
        raise _not_found() from None
    return RedirectResponse(f"/events/{event.id}/qr", status_code=303)


@router.get("/events/{event_id}/qr", response_class=HTMLResponse)
def event_qr(request: Request, event_id: str, user: SignedInUser):
    try:
        event = get_backend().get_event(user.access_token, user.id, event_id)
    except NotFound:
        raise _not_found() from None
    check_in_url = f"{get_settings().app_base_url}/e/{event.qr_token}"
    return templates.TemplateResponse(
        request,
        "event_qr.html",
        {
            "event": event,
            "qr": qr_svg(check_in_url),
            "check_in_url": check_in_url,
            "check_in_open": event.check_in_open(datetime.now(UTC)),
        },
    )


@router.get("/g/{invite_slug}", response_class=HTMLResponse)
def invite(request: Request, invite_slug: str, user: SignedInUser):
    return templates.TemplateResponse(request, "invite.html", {"invite_slug": invite_slug})


@router.post("/g/{invite_slug}/join")
def join(invite_slug: str, user: UserWithProfile):
    try:
        group = get_backend().join_group(user.access_token, user.id, invite_slug)
    except NotFound:
        raise _not_found() from None
    return RedirectResponse(f"/groups/{group.id}", status_code=303)
