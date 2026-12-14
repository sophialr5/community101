"""Scanning the QR code, and today's attendee list.

The scan page does the whole check-in in one backend call, then shows who's
here. The list checks for new arrivals every 10 seconds while it's open.
"""

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.auth import SignedInUser, UserWithProfile
from app.backends import CheckInError, NotAllowed, NotFound, get_backend
from app.templating import templates

router = APIRouter()

PROBLEMS = {
    "invalid_code": "This QR code isn't one we know. Ask whoever's hosting to show it again.",
    "outside_window": (
        "Check-in for this event is closed. It opens 30 minutes before the start "
        "and closes 3 hours after."
    ),
}


@router.get("/e/{qr_token}")
def scan(request: Request, qr_token: str, user: UserWithProfile):
    try:
        event = get_backend().check_in(user.access_token, user.id, qr_token)
    except CheckInError as error:
        return templates.TemplateResponse(
            request,
            "check_in_problem.html",
            {"message": PROBLEMS.get(error.problem, "Something went wrong. Try scanning again.")},
            status_code=400,
        )
    return RedirectResponse(f"/events/{event.id}/people", status_code=303)


def _attendees(user, event_id: str):
    backend = get_backend()
    try:
        event = backend.get_event(user.access_token, user.id, event_id)
        people = backend.attendees(user.access_token, user.id, event_id)
    except (NotFound, NotAllowed):
        # Only people checked in to this event may see who else is here.
        raise HTTPException(status_code=404, detail="Not found") from None
    states = backend.connection_states(user.access_token, user.id)
    return {"event": event, "attendees": people, "states": states, "me": user.id}


@router.get("/events/{event_id}/people", response_class=HTMLResponse)
def people(request: Request, event_id: str, user: SignedInUser):
    return templates.TemplateResponse(request, "people.html", _attendees(user, event_id))


def people_list_response(request: Request, event_id: str, user):
    return templates.TemplateResponse(request, "_people_list.html", _attendees(user, event_id))


@router.get("/events/{event_id}/people/list", response_class=HTMLResponse)
def people_list(request: Request, event_id: str, user: SignedInUser):
    """Just the list, for the page to swap in every 10 seconds."""
    return people_list_response(request, event_id, user)
