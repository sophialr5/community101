"""Blocking and reporting someone, from the attendee list or a chat.

A block takes effect in the database at once: both people disappear from each
other's attendee lists, connections, chats and photos. Reports are saved for
review; emailing the group's organizer comes with the background jobs.
"""

from typing import Annotated

from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import HTMLResponse

from app.auth import UserWithProfile
from app.backends import NotFound, get_backend
from app.templating import templates

router = APIRouter()

REASON_MAX_LENGTH = 1000


def _person(user, other_id: str):
    if other_id == user.id:
        raise HTTPException(status_code=404, detail="Not found")
    try:
        return get_backend().get_person(user.access_token, user.id, other_id)
    except NotFound:
        raise HTTPException(status_code=404, detail="Not found") from None


def _group_id(user, event_id: str | None) -> str | None:
    if not event_id:
        return None
    try:
        return get_backend().get_event(user.access_token, user.id, event_id).group_id
    except NotFound:
        return None


def _page(request: Request, person, event: str | None, status_code: int = 200, **context):
    return templates.TemplateResponse(
        request,
        "safety.html",
        {"person": person, "event": event or "", **context},
        status_code=status_code,
    )


@router.get("/people/{other_id}/safety", response_class=HTMLResponse)
def safety(request: Request, other_id: str, user: UserWithProfile, event: str | None = None):
    return _page(request, _person(user, other_id), event)


@router.post("/people/{other_id}/block", response_class=HTMLResponse)
def block(request: Request, other_id: str, user: UserWithProfile):
    person = _person(user, other_id)
    get_backend().block(user.access_token, user.id, other_id)
    return templates.TemplateResponse(
        request, "safety_done.html", {"person": person, "blocked": True}
    )


@router.post("/people/{other_id}/report", response_class=HTMLResponse)
def report(
    request: Request,
    other_id: str,
    user: UserWithProfile,
    reason: Annotated[str, Form()],
    event: Annotated[str, Form()] = "",
    also_block: Annotated[bool, Form()] = False,
):
    person = _person(user, other_id)
    reason = reason.strip()
    if not 1 <= len(reason) <= REASON_MAX_LENGTH:
        return _page(
            request,
            person,
            event,
            400,
            reason=reason,
            error=f"Tell us what happened (up to {REASON_MAX_LENGTH} characters).",
        )
    backend = get_backend()
    backend.report(user.access_token, user.id, other_id, reason, _group_id(user, event))
    if also_block:
        backend.block(user.access_token, user.id, other_id)
    return templates.TemplateResponse(
        request, "safety_done.html", {"person": person, "reported": True, "blocked": also_block}
    )
