"""An in-memory stand-in for Supabase, for trying the app without a project.

Nothing is emailed and nothing is saved to disk: sign-in codes are shown on the
page, and everything resets when the server restarts. The privacy rules are
enforced and tested in the real database (supabase/migrations, tests/db), not
here, so use this for clicking around, not for checking who can see what.
"""

import math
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
    ConnectionStates,
    Event,
    Group,
    InboxItem,
    Message,
    NotAllowed,
    NotFound,
    Photo,
    Plan,
    PlanError,
    PlanPerson,
    PlanProgress,
    PlanSlot,
    PlanStatus,
    Profile,
    Session,
    Thread,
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
        self._taps: dict[tuple[str, str], datetime] = {}  # (from, to) -> time
        self._connections: dict[frozenset[str], str] = {}  # pair -> thread id
        self._thread_members: dict[str, dict[str, datetime]] = {}  # thread -> {user: last read}
        self._messages: list[tuple[str, Message]] = []  # (thread id, message)
        self._blocks: set[tuple[str, str]] = set()  # (blocker, blocked)
        self.reports: list[dict] = []  # public so tests can look
        self._plans: dict[str, Plan] = {}
        self._plan_members: dict[str, dict[str, datetime | None]] = {}  # plan -> {user: answered}
        self._plan_slots: dict[str, list[PlanSlot]] = {}
        self._answers: dict[tuple[str, str], set[str]] = {}  # (plan, user) -> yes slot ids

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

    def _blocked(self, a: str, b: str) -> bool:
        return (a, b) in self._blocks or (b, a) in self._blocks

    def _can_see_profile(self, viewer_id: str, profile_id: str) -> bool:
        if viewer_id == profile_id:
            return True
        if self._blocked(viewer_id, profile_id):
            return False
        if frozenset((viewer_id, profile_id)) in self._connections:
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
            if uid in self._profiles and not self._blocked(user_id, uid)
        ]

    # Connect

    def _checked_in(self, event_id: str, user_id: str) -> bool:
        return (event_id, user_id) in self._check_ins

    def connect(self, access_token, user_id, event_id, other_id):
        self._caller(access_token, user_id)
        if (
            other_id == user_id
            or self._blocked(user_id, other_id)
            or not self._checked_in(event_id, user_id)
            or not self._checked_in(event_id, other_id)
        ):
            raise NotAllowed(other_id)
        pair = frozenset((user_id, other_id))
        with self._lock:
            if pair in self._connections:
                return self._connections[pair]
            self._taps.setdefault((user_id, other_id), datetime.now(UTC))
            if (other_id, user_id) not in self._taps:
                return None
            thread_id = str(uuid.uuid4())
            now = datetime.now(UTC)
            self._thread_members[thread_id] = {user_id: now, other_id: now}
            self._connections[pair] = thread_id
            return thread_id

    def connection_states(self, access_token: str, user_id: str) -> ConnectionStates:
        self._caller(access_token, user_id)
        threads = {
            next(iter(pair - {user_id})): tid
            for pair, tid in self._connections.items()
            if user_id in pair and not self._blocked(*pair)
        }
        tapped = frozenset(to for (frm, to) in self._taps if frm == user_id and to not in threads)
        return ConnectionStates(tapped=tapped, threads=threads)

    # Chat

    def _member_of(self, thread_id: str, user_id: str) -> dict[str, datetime]:
        members = self._thread_members.get(thread_id)
        if members is None or user_id not in members:
            raise NotFound(thread_id)
        if any(self._blocked(user_id, other) for other in members if other != user_id):
            raise NotFound(thread_id)
        return members

    def inbox(self, access_token: str, user_id: str) -> list[InboxItem]:
        states = self.connection_states(access_token, user_id)
        items = []
        for other_id, thread_id in states.threads.items():
            last_read = self._thread_members[thread_id][user_id]
            mine = [m for tid, m in self._messages if tid == thread_id]
            last = mine[-1] if mine else None
            other = self._profiles[other_id]
            items.append(
                InboxItem(
                    thread_id,
                    other_id,
                    other.first_name,
                    other.photo_path,
                    last.body if last else None,
                    last.created_at if last else last_read,
                    bool(last and last.sender_id != user_id and last.created_at > last_read),
                )
            )
        return sorted(items, key=lambda i: i.last_at, reverse=True)

    def get_thread(self, access_token: str, user_id: str, thread_id: str) -> Thread:
        self._caller(access_token, user_id)
        members = self._member_of(thread_id, user_id)
        others = [
            Attendee(uid, self._profiles[uid].first_name, self._profiles[uid].photo_path)
            for uid in members
            if uid != user_id
        ]
        return Thread(thread_id, others)

    def messages(self, access_token: str, user_id: str, thread_id: str) -> list[Message]:
        self._caller(access_token, user_id)
        self._member_of(thread_id, user_id)
        return [m for tid, m in self._messages if tid == thread_id][-100:]

    def send_message(self, access_token, user_id, thread_id, body):
        self._caller(access_token, user_id)
        try:
            self._member_of(thread_id, user_id)
        except NotFound:
            raise NotAllowed(thread_id) from None
        with self._lock:
            message = Message(len(self._messages) + 1, user_id, body, datetime.now(UTC))
            self._messages.append((thread_id, message))

    def mark_read(self, access_token: str, user_id: str, thread_id: str) -> None:
        self._caller(access_token, user_id)
        with self._lock:
            self._member_of(thread_id, user_id)[user_id] = datetime.now(UTC)

    # Safety

    def get_person(self, access_token: str, user_id: str, other_id: str) -> Attendee:
        self._caller(access_token, user_id)
        profile = self._profiles.get(other_id)
        if profile is None or not self._can_see_profile(user_id, other_id):
            raise NotFound(other_id)
        return Attendee(other_id, profile.first_name, profile.photo_path)

    def block(self, access_token: str, user_id: str, other_id: str) -> None:
        self._caller(access_token, user_id)
        if other_id != user_id:
            with self._lock:
                self._blocks.add((user_id, other_id))

    def report(self, access_token, user_id, other_id, reason, group_id):
        self._caller(access_token, user_id)
        with self._lock:
            self.reports.append(
                {"reporter": user_id, "reported": other_id, "reason": reason, "group": group_id}
            )

    # Plans

    def create_plan(
        self,
        access_token,
        user_id,
        title,
        invitee_ids,
        window_start,
        window_end,
        duration_min,
        vibe,
        budget,
        deadline_at,
        slot_starts,
    ):
        self._caller(access_token, user_id)
        others = {i for i in invitee_ids if i != user_id}
        if not 1 <= len(others) <= 7:
            raise PlanError("invitee_count")
        mine = self.connection_states(access_token, user_id).threads
        if any(i not in mine for i in others):
            raise NotAllowed("not_a_connection")
        if deadline_at <= datetime.now(UTC):
            raise PlanError("deadline_passed")
        if not 1 <= len(slot_starts) <= 60:
            raise PlanError("slot_count")
        if any(s <= deadline_at for s in slot_starts):
            raise PlanError("slots_before_deadline")
        plan = Plan(
            str(uuid.uuid4()),
            user_id,
            title,
            window_start,
            window_end,
            duration_min,
            vibe or None,
            budget,
            deadline_at,
            PlanStatus.COLLECTING,
            secrets.token_urlsafe(30),
        )
        length = timedelta(minutes=duration_min)
        with self._lock:
            self._plans[plan.id] = plan
            self._plan_members[plan.id] = {uid: None for uid in [user_id, *others]}
            self._plan_slots[plan.id] = [
                PlanSlot(str(uuid.uuid4()), start, start + length, 0)
                for start in sorted(set(slot_starts))
            ]
        return plan

    def _plan_for(self, user_id: str, plan_id: str) -> Plan:
        if user_id not in self._plan_members.get(plan_id, {}):
            raise NotFound(plan_id)
        return self._plans[plan_id]

    def my_plans(self, access_token: str, user_id: str) -> list[Plan]:
        self._caller(access_token, user_id)
        mine = [self._plans[pid] for pid, who in self._plan_members.items() if user_id in who]
        return list(reversed(mine))

    def get_plan(self, access_token: str, user_id: str, share_token: str) -> Plan:
        self._caller(access_token, user_id)
        plan = next((p for p in self._plans.values() if p.share_token == share_token), None)
        if plan is None:
            raise NotFound(share_token)
        return self._plan_for(user_id, plan.id)

    def plan_people(self, access_token, user_id, plan_id):
        self._caller(access_token, user_id)
        plan = self._plan_for(user_id, plan_id)
        people = [
            PlanPerson(
                uid,
                self._profiles[uid].first_name,
                self._profiles[uid].photo_path,
                uid == plan.creator_id,
                (answered is not None) if user_id == plan.creator_id else None,
            )
            for uid, answered in self._plan_members[plan_id].items()
            if uid == user_id or not self._blocked(user_id, uid)
        ]
        return sorted(people, key=lambda p: (not p.is_creator, p.first_name))

    def plan_progress(self, access_token, user_id, plan_id):
        self._caller(access_token, user_id)
        self._plan_for(user_id, plan_id)
        members = self._plan_members[plan_id]
        yes = [ids for (pid, _), ids in self._answers.items() if pid == plan_id]
        answered = sum(a is not None for a in members.values())
        # Same rule as the database: no counts until 2 people and half have answered.
        show = answered >= max(2, math.ceil(len(members) / 2))
        slots = [
            replace(slot, can_count=sum(slot.id in ids for ids in yes) if show else None)
            for slot in self._plan_slots[plan_id]
        ]
        return PlanProgress(slots, answered, len(members))

    def my_answers(self, access_token, user_id, plan_id):
        self._caller(access_token, user_id)
        self._plan_for(user_id, plan_id)
        answers = self._answers.get((plan_id, user_id))
        return set(answers) if answers is not None else None

    def save_answers(self, access_token, user_id, plan_id, can_slot_ids):
        self._caller(access_token, user_id)
        try:
            plan = self._plan_for(user_id, plan_id)
        except NotFound:
            raise NotAllowed(plan_id) from None
        if plan.status != PlanStatus.COLLECTING:
            raise PlanError("plan_closed")
        valid = {slot.id for slot in self._plan_slots[plan_id]}
        with self._lock:
            self._answers[(plan_id, user_id)] = set(can_slot_ids) & valid
            self._plan_members[plan_id][user_id] = datetime.now(UTC)

    def plan_preview(self, share_token: str) -> str | None:
        plan = next((p for p in self._plans.values() if p.share_token == share_token), None)
        if plan is None or plan.creator_id not in self._profiles:
            return None
        return self._profiles[plan.creator_id].first_name
