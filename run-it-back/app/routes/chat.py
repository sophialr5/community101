"""Connecting with people from an event, and chatting once it's mutual.

Chat isn't live: an open chat checks for new messages every 10 seconds, which
keeps the app to plain pages with no socket server. The architecture doc's
"Scaling and later improvements" section says when to switch to live updates.
"""

from typing import Annotated

from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.auth import UserWithProfile
from app.backends import MESSAGE_MAX_LENGTH, NotAllowed, NotFound, get_backend
from app.routes.checkin import people_list_response
from app.templating import templates

router = APIRouter()


def _is_htmx(request: Request) -> bool:
    return request.headers.get("HX-Request") == "true"


@router.post("/events/{event_id}/connect/{profile_id}")
def connect(request: Request, event_id: str, profile_id: str, user: UserWithProfile):
    try:
        get_backend().connect(user.access_token, user.id, event_id, profile_id)
    except NotAllowed:
        raise HTTPException(status_code=404, detail="Not found") from None
    if _is_htmx(request):
        return people_list_response(request, event_id, user)
    return RedirectResponse(f"/events/{event_id}/people", status_code=303)


@router.get("/connections", response_class=HTMLResponse)
def connections(request: Request, user: UserWithProfile):
    inbox = get_backend().inbox(user.access_token, user.id)
    return templates.TemplateResponse(request, "connections.html", {"inbox": inbox})


def _thread(user, thread_id: str):
    try:
        return get_backend().get_thread(user.access_token, user.id, thread_id)
    except NotFound:
        raise HTTPException(status_code=404, detail="Not found") from None


def _messages_response(
    request: Request, user, thread, status_code: int = 200, partial: bool = False, **context
):
    backend = get_backend()
    messages = backend.messages(user.access_token, user.id, thread.id)
    backend.mark_read(user.access_token, user.id, thread.id)
    names = {person.profile_id: person.first_name for person in thread.others}
    template = "_messages.html" if partial or _is_htmx(request) else "chat.html"
    return templates.TemplateResponse(
        request,
        template,
        {"thread": thread, "messages": messages, "names": names, "me": user.id, **context},
        status_code=status_code,
    )


@router.get("/chat/{thread_id}", response_class=HTMLResponse)
def chat(request: Request, thread_id: str, user: UserWithProfile):
    return _messages_response(request, user, _thread(user, thread_id))


@router.get("/chat/{thread_id}/messages", response_class=HTMLResponse)
def chat_messages(request: Request, thread_id: str, user: UserWithProfile):
    """Just the messages, for the open chat to swap in every 10 seconds."""
    return _messages_response(request, user, _thread(user, thread_id), partial=True)


@router.post("/chat/{thread_id}")
def send(
    request: Request,
    thread_id: str,
    user: UserWithProfile,
    body: Annotated[str, Form()],
):
    thread = _thread(user, thread_id)
    body = body.strip()
    if not 1 <= len(body) <= MESSAGE_MAX_LENGTH:
        return _messages_response(
            request,
            user,
            thread,
            400,
            error=f"Messages can be 1 to {MESSAGE_MAX_LENGTH} characters.",
        )
    try:
        get_backend().send_message(user.access_token, user.id, thread_id, body)
    except NotAllowed:
        raise HTTPException(status_code=404, detail="Not found") from None
    if _is_htmx(request):
        return _messages_response(request, user, thread)
    return RedirectResponse(f"/chat/{thread_id}", status_code=303)
