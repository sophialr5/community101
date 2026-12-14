"""An in-memory stand-in for Supabase, for trying the app without a project.

Nothing is emailed and nothing is saved to disk: sign-in codes are shown on the
page, and everything resets when the server restarts. The privacy rules are
enforced and tested in the real database (supabase/migrations, tests/db), not
here, so use this for clicking around, not for checking who can see what.
"""

import secrets
import threading
import time
import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta

from app.backends.base import (
    Attendee,
    AuthError,
    CheckInError,
    Claims,
    Event,
    Group,
    NotAllowed,
    NotFound,
    Photo,
    Profile,
    Session,
)

ACCESS_TOKEN_SECONDS = 3600
DEMO_CODE_LENGTH = 6


class MockBackend:
    is_demo = True
    supports_google = False

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._users_by_email: dict[str, str] = {}
        self._pending_codes: dict[str, str] = {}
        self._access_tokens: dict[str, tuple[str, float]] = {}  # token -> (user id, expiry)
        self._refresh_tokens: dict[str, str] = {}  # token -> user id
        self._profiles: dict[str, Profile] = {}
        self._groups: dict[str, Group] = {}  # stored with my_role=None
        self._members: dict[tuple[str, str], str] = {}  # (group id, user id) -> role
        self._events: dict[str, Event] = {}
        self._check_ins: dict[tuple[str, str], datetime] = {}  # (event id, user id) -> time
        self._photos: dict[str, bytes] = {}  # photo path -> JPEG

    # Sign-in

    def send_email_code(self, email: str) -> str:
        code = "".join(secrets.choice("0123456789") for _ in range(DEMO_CODE_LENGTH))
        with self._lock:
            self._pending_codes[email] = code
        return code

    def verify_email_code(self, email: str, code: str) -> Session:
        with self._lock:
            if not code or self._pending_codes.get(email) != code:
                raise AuthError("wrong code")
            del self._pending_codes[email]
            user_id = self._users_by_email.setdefault(email, str(uuid.uuid4()))
        return self._new_session(user_id)

    def start_google_sign_in(self, redirect_to: str) -> tuple[str, str]:
        raise AuthError("Google sign-in needs a Supabase project")

    def finish_google_sign_in(self, code: str, verifier: str) -> Session:
        raise AuthError("Google sign-in needs a Supabase project")

    def refresh(self, refresh_token: str) -> Session:
        with self._lock:
            user_id = self._refresh_tokens.pop(refresh_token, None)
        if user_id is None:
            raise AuthError("unknown refresh token")
        return self._new_session(user_id)

    def verify_access_token(self, token: str) -> Claims | None:
        with self._lock:
            entry = self._access_tokens.get(token)
            if entry is None or entry[1] < time.time():
                return None
            user_id = entry[0]
            email = next((e for e, uid in self._users_by_email.items() if uid == user_id), None)
        return Claims(user_id=user_id, email=email)

    def _new_session(self, user_id: str) -> Session:
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        with self._lock:
            self._access_tokens[access] = (user_id, time.time() + ACCESS_TOKEN_SECONDS)
            self._refresh_tokens[refresh] = user_id
            email = next((e for e, uid in self._users_by_email.items() if uid == user_id), None)
        return Session(access, refresh, ACCESS_TOKEN_SECONDS, user_id, email)

    def expire_access_token(self, token: str) -> None:
        """For tests: make a token look expired."""
        with self._lock:
            user_id, _ = self._access_tokens[token]
            self._access_tokens[token] = (user_id, time.time() - 1)

    # Profiles

    def _caller(self, access_token: str, user_id: str) -> None:
        claims = self.verify_access_token(access_token)
        if claims is None or claims.user_id != user_id:
            raise AuthError("not signed in as this person")

    def get_own_profile(self, access_token: str, user_id: str) -> Profile | None:
        self._caller(access_token, user_id)
        return self._profiles.get(user_id)

    def save_own_profile(self, access_token: str, user_id: str, first_name: str) -> None:
        self._caller(access_token, user_id)
        with self._lock:
            old = self._profiles.get(user_id)
            photo_path = old.photo_path if old else None
            self._profiles[user_id] = Profile(user_id, first_name, photo_path)

    # Photos

    def set_own_photo(self, access_token: str, user_id: str, jpeg: bytes) -> str:
        self._caller(access_token, user_id)
        path = f"{user_id}/{uuid.uuid4()}.jpg"
        with self._lock:
            profile = self._profiles[user_id]
            if profile.photo_path:
                self._photos.pop(profile.photo_path, None)
            self._photos[path] = jpeg
            self._profiles[user_id] = replace(profile, photo_path=path)
        return path

    def remove_own_photo(self, access_token: str, user_id: str) -> None:
        self._caller(access_token, user_id)
        with self._lock:
            profile = self._profiles.get(user_id)
            if profile and profile.photo_path:
                self._photos.pop(profile.photo_path, None)
                self._profiles[user_id] = replace(profile, photo_path=None)

    def _can_see_profile(self, viewer_id: str, profile_id: str) -> bool:
        if viewer_id == profile_id:
            return True
        mine = {eid for (eid, uid) in self._check_ins if uid == viewer_id}
        return any(eid in mine for (eid, uid) in self._check_ins if uid == profile_id)

    def get_photo(self, access_token: str, user_id: str, photo_path: str) -> Photo:
        self._caller(access_token, user_id)
        owner = photo_path.split("/", 1)[0]
        data = self._photos.get(photo_path)
        if data is None or not self._can_see_profile(user_id, owner):
            raise NotFound(photo_path)
        return Photo(data=data)

    # Groups

    def _role(self, group_id: str, user_id: str) -> str | None:
        return self._members.get((group_id, user_id))

    def _as_seen_by(self, group: Group, user_id: str) -> Group:
        return replace(group, my_role=self._role(group.id, user_id))

    def create_group(self, access_token: str, user_id: str, name: str) -> Group:
        self._caller(access_token, user_id)
        group = Group(str(uuid.uuid4()), name, secrets.token_urlsafe(16), None)
        with self._lock:
            self._groups[group.id] = group
            self._members[(group.id, user_id)] = "organizer"
        return self._as_seen_by(group, user_id)

    def my_groups(self, access_token: str, user_id: str) -> list[Group]:
        self._caller(access_token, user_id)
        mine = [g for g in self._groups.values() if self._role(g.id, user_id)]
        return sorted((self._as_seen_by(g, user_id) for g in mine), key=lambda g: g.name)

    def get_group(self, access_token: str, user_id: str, group_id: str) -> Group:
        self._caller(access_token, user_id)
        group = self._groups.get(group_id)
        if group is None or not self._role(group_id, user_id):
            raise NotFound(group_id)
        return self._as_seen_by(group, user_id)

    def join_group(self, access_token: str, user_id: str, invite_slug: str) -> Group:
        self._caller(access_token, user_id)
        group = next((g for g in self._groups.values() if g.invite_slug == invite_slug), None)
        if group is None:
            raise NotFound(invite_slug)
        with self._lock:
            self._members.setdefault((group.id, user_id), "member")
        return self._as_seen_by(group, user_id)

    # Events and check-in

    def start_event(self, access_token, user_id, group_id, title, starts_at, location_text):
        self._caller(access_token, user_id)
        if not self._role(group_id, user_id):
            raise NotAllowed(group_id)
        with self._lock:
            for event in self._events.values():
                if event.group_id == group_id and event.starts_at == starts_at:
                    return event
            event = Event(
                str(uuid.uuid4()),
                group_id,
                title,
                starts_at,
                location_text,
                secrets.token_urlsafe(30),
            )
            self._events[event.id] = event
        return event

    def group_events(self, access_token: str, user_id: str, group_id: str) -> list[Event]:
        self.get_group(access_token, user_id, group_id)
        since = datetime.now(UTC) - timedelta(days=1)
        events = [e for e in self._events.values() if e.group_id == group_id]
        return sorted((e for e in events if e.starts_at >= since), key=lambda e: e.starts_at)

    def get_event(self, access_token: str, user_id: str, event_id: str) -> Event:
        self._caller(access_token, user_id)
        event = self._events.get(event_id)
        if event is None or not self._role(event.group_id, user_id):
            raise NotFound(event_id)
        return event

    def check_in(self, access_token: str, user_id: str, qr_token: str) -> Event:
        self._caller(access_token, user_id)
        if user_id not in self._profiles:
            raise CheckInError("profile_required")
        event = next((e for e in self._events.values() if e.qr_token == qr_token), None)
        if event is None:
            raise CheckInError("invalid_code")
        if not event.check_in_open(datetime.now(UTC)):
            raise CheckInError("outside_window")
        with self._lock:
            self._members.setdefault((event.group_id, user_id), "member")
            self._check_ins.setdefault((event.id, user_id), datetime.now(UTC))
        return event

    def attendees(self, access_token: str, user_id: str, event_id: str) -> list[Attendee]:
        self._caller(access_token, user_id)
        if (event_id, user_id) not in self._check_ins:
            raise NotAllowed(event_id)
        here = sorted(
            ((at, uid) for (eid, uid), at in self._check_ins.items() if eid == event_id),
        )
        return [
            Attendee(uid, self._profiles[uid].first_name, self._profiles[uid].photo_path)
            for _, uid in here
            if uid in self._profiles
        ]
