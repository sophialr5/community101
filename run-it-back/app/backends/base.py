"""The contract both backends follow. Adding a feature means adding a method
here, then writing it once for Supabase and once for the mock."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from enum import StrEnum
from typing import Literal, Protocol

# The QR code works from 30 minutes before the start to 3 hours after,
# so nobody checks in from home. The database enforces the same window.
CHECK_IN_OPENS_BEFORE = timedelta(minutes=30)
CHECK_IN_CLOSES_AFTER = timedelta(hours=3)


class AuthError(Exception):
    """Sign-in failed: a wrong code, an expired link, a bad token."""


class NotFound(Exception):
    """It doesn't exist, or the caller isn't allowed to know it exists."""


class NotAllowed(Exception):
    """The caller can see it but can't do this to it."""


CheckInProblem = Literal["invalid_code", "outside_window", "profile_required"]


class CheckInError(Exception):
    def __init__(self, problem: CheckInProblem):
        super().__init__(problem)
        self.problem = problem


@dataclass(frozen=True)
class Session:
    access_token: str
    refresh_token: str
    expires_in: int  # seconds until the access token expires
    user_id: str
    email: str | None


@dataclass(frozen=True)
class Claims:
    """What a valid access token says about who is calling."""

    user_id: str
    email: str | None


@dataclass(frozen=True)
class Profile:
    id: str
    first_name: str
    photo_path: str | None = None  # "<profile id>/<random name>.jpg" in storage


@dataclass(frozen=True)
class Photo:
    """Where the browser gets a photo: a short-lived link, or the bytes themselves."""

    url: str | None = None
    data: bytes | None = None


@dataclass(frozen=True)
class Group:
    id: str
    name: str
    invite_slug: str
    my_role: str | None  # "organizer", "member", or None if not a member


@dataclass(frozen=True)
class Event:
    id: str
    group_id: str
    title: str
    starts_at: datetime  # timezone-aware
    location_text: str | None
    qr_token: str

    def check_in_open(self, now: datetime) -> bool:
        return (
            self.starts_at - CHECK_IN_OPENS_BEFORE <= now <= self.starts_at + CHECK_IN_CLOSES_AFTER
        )


@dataclass(frozen=True)
class Attendee:
    profile_id: str
    first_name: str
    photo_path: str | None


@dataclass(frozen=True)
class ConnectionStates:
    """For drawing Connect buttons: who you tapped, and who you're connected to."""

    tapped: frozenset[str]  # profile ids you tapped that haven't tapped you back
    threads: dict[str, str]  # connected profile id -> your direct chat with them


@dataclass(frozen=True)
class InboxItem:
    thread_id: str
    other_id: str
    other_name: str
    other_photo: str | None
    last_body: str | None
    last_at: datetime
    unread: bool


@dataclass(frozen=True)
class Message:
    id: int
    sender_id: str | None  # None once the sender deletes their account
    body: str
    created_at: datetime


@dataclass(frozen=True)
class Thread:
    id: str
    others: list[Attendee]  # everyone in the chat except you


MESSAGE_MAX_LENGTH = 2000


class PlanStatus(StrEnum):
    """Matches the plan_status enum in the database."""

    COLLECTING = "collecting"  # people are picking times
    VOTING = "voting"
    LOCKED = "locked"
    CANCELLED = "cancelled"


class PlanError(Exception):
    """A plan the database refused, such as a deadline in the past."""

    def __init__(self, problem: str):
        super().__init__(problem)
        self.problem = problem


@dataclass(frozen=True)
class Plan:
    id: str
    creator_id: str | None
    title: str
    window_start: date
    window_end: date
    duration_min: int
    vibe: str | None
    budget: int | None  # 0 free, 1 $, 2 $$, 3 $$$; None: any
    deadline_at: datetime
    status: PlanStatus
    share_token: str


@dataclass(frozen=True)
class PlanPerson:
    profile_id: str
    first_name: str
    photo_path: str | None
    is_creator: bool
    answered: bool | None  # only filled in for the plan's creator


@dataclass(frozen=True)
class PlanSlot:
    id: str
    starts_at: datetime
    ends_at: datetime
    can_count: int | None  # how many can make it, never who; None until half answered


@dataclass(frozen=True)
class PlanProgress:
    slots: list[PlanSlot]
    answered: int
    invited: int  # the creator included


class Backend(Protocol):
    is_demo: bool
    supports_google: bool

    # Sign-in
    def send_email_code(self, email: str) -> str | None:
        """Send a sign-in code. The mock returns the code so the page can show it."""

    def verify_email_code(self, email: str, code: str) -> Session: ...

    def start_google_sign_in(self, redirect_to: str) -> tuple[str, str]:
        """Returns (url to send the person to, verifier to keep until the callback)."""

    def finish_google_sign_in(self, code: str, verifier: str) -> Session: ...

    def refresh(self, refresh_token: str) -> Session: ...

    def verify_access_token(self, token: str) -> Claims | None: ...

    # Profiles. Every call acts as the signed-in person (access_token).
    def get_own_profile(self, access_token: str, user_id: str) -> Profile | None: ...

    def save_own_profile(self, access_token: str, user_id: str, first_name: str) -> None: ...

    # Photos. The JPEG is already cleaned up by app.photos.prepare_photo.
    def set_own_photo(self, access_token: str, user_id: str, jpeg: bytes) -> str:
        """Stores a new photo, replaces the old one, and returns the new photo_path."""

    def remove_own_photo(self, access_token: str, user_id: str) -> None: ...

    def get_photo(self, access_token: str, user_id: str, photo_path: str) -> Photo:
        """Only your own photo, or the photo of someone you were checked in with.
        Raises NotFound otherwise, the same as for a photo that doesn't exist."""

    # Groups. Members only: there is no directory and no way to list others' groups.
    def create_group(self, access_token: str, user_id: str, name: str) -> Group: ...

    def my_groups(self, access_token: str, user_id: str) -> list[Group]: ...

    def get_group(self, access_token: str, user_id: str, group_id: str) -> Group:
        """Raises NotFound unless the caller is a member."""

    def join_group(self, access_token: str, user_id: str, invite_slug: str) -> Group:
        """Raises NotFound for an unknown invite link."""

    # Events and check-in
    def start_event(
        self,
        access_token: str,
        user_id: str,
        group_id: str,
        title: str,
        starts_at: datetime,
        location_text: str | None,
    ) -> Event:
        """Members only (NotAllowed otherwise). Same group and start time = same event."""

    def group_events(self, access_token: str, user_id: str, group_id: str) -> list[Event]:
        """Events from the last day onward, soonest first."""

    def get_event(self, access_token: str, user_id: str, event_id: str) -> Event:
        """Raises NotFound unless the caller is a member of the event's group."""

    def check_in(self, access_token: str, user_id: str, qr_token: str) -> Event:
        """Joins the group and checks in. Raises CheckInError."""

    def attendees(self, access_token: str, user_id: str, event_id: str) -> list[Attendee]:
        """Only for people checked in to the event (NotAllowed otherwise), oldest first."""

    # Connect. Only with someone you were checked in with (NotAllowed otherwise).
    def connect(self, access_token: str, user_id: str, event_id: str, other_id: str) -> str | None:
        """Returns the direct chat's thread id once both have tapped, else None."""

    def connection_states(self, access_token: str, user_id: str) -> ConnectionStates: ...

    # Chat. Members only; a block hides the chat from both people.
    def inbox(self, access_token: str, user_id: str) -> list[InboxItem]:
        """Your chats, most recent activity first."""

    def get_thread(self, access_token: str, user_id: str, thread_id: str) -> Thread:
        """Raises NotFound unless you're in it and nobody in it blocked you or was blocked."""

    def messages(self, access_token: str, user_id: str, thread_id: str) -> list[Message]:
        """The latest 100 messages, oldest first."""

    def send_message(self, access_token: str, user_id: str, thread_id: str, body: str) -> None:
        """Raises NotAllowed if you can't write here."""

    def mark_read(self, access_token: str, user_id: str, thread_id: str) -> None: ...

    # Safety. Blocking hides both people from each other everywhere, at once.
    def get_person(self, access_token: str, user_id: str, other_id: str) -> Attendee:
        """Someone you can see (checked in together or connected). NotFound otherwise."""

    def block(self, access_token: str, user_id: str, other_id: str) -> None: ...

    def report(
        self, access_token: str, user_id: str, other_id: str, reason: str, group_id: str | None
    ) -> None:
        """Saved for the team (and later emailed to the group's organizer)."""

    # Plans. Only people in a plan can see it (NotFound for anyone else).
    def create_plan(
        self,
        access_token: str,
        user_id: str,
        title: str,
        invitee_ids: list[str],
        window_start: date,
        window_end: date,
        duration_min: int,
        vibe: str | None,
        budget: int | None,
        deadline_at: datetime,
        slot_starts: list[datetime],
    ) -> Plan:
        """Invitees must be your connections. Raises PlanError or NotAllowed."""

    def my_plans(self, access_token: str, user_id: str) -> list[Plan]:
        """Plans you're in, newest first."""

    def get_plan(self, access_token: str, user_id: str, share_token: str) -> Plan: ...

    def plan_people(self, access_token: str, user_id: str, plan_id: str) -> list[PlanPerson]: ...

    def plan_progress(self, access_token: str, user_id: str, plan_id: str) -> PlanProgress: ...

    def my_answers(self, access_token: str, user_id: str, plan_id: str) -> set[str] | None:
        """Slot ids you said yes to, or None if you haven't answered."""

    def save_answers(
        self, access_token: str, user_id: str, plan_id: str, can_slot_ids: list[str]
    ) -> None: ...

    def plan_preview(self, share_token: str) -> str | None:
        """The creator's first name for a link preview, without signing in."""
