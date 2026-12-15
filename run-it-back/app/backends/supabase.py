"""The real backend: Supabase Auth for sign-in, Postgres for data.

Access tokens are checked against Supabase's public signing keys, which are
fetched once and cached, so a normal request costs no extra call to Supabase.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache

import jwt
from postgrest.exceptions import APIError
from postgrest.types import ReturnMethod
from supabase_auth import SyncMemoryStorage

from app import supabase_client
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
from app.config import get_settings


def _session(result) -> Session:
    if not result or not result.session:
        raise AuthError("no session returned")
    s = result.session
    return Session(
        access_token=s.access_token,
        refresh_token=s.refresh_token,
        expires_in=s.expires_in,
        user_id=s.user.id,
        email=s.user.email,
    )


EVENT_COLUMNS = "id, group_id, title, starts_at, location_text, qr_token"


def _event(row: dict) -> Event:
    return Event(
        id=row["id"],
        group_id=row["group_id"],
        title=row["title"],
        starts_at=datetime.fromisoformat(row["starts_at"]),
        location_text=row.get("location_text"),
        qr_token=row["qr_token"],
    )


PHOTO_BUCKET = "profile-photos"
# A signed photo link works for an hour. The app tells browsers to reuse the
# redirect to it for a little less, so a photo loads once per hour at most.
PHOTO_LINK_SECONDS = 3600


PLAN_COLUMNS = (
    "id, creator_id, title, window_start, window_end, duration_min, vibe, budget,"
    " deadline_at, status, share_token"
)


def _plan(row: dict) -> Plan:
    return Plan(
        id=row["id"],
        creator_id=row["creator_id"],
        title=row["title"],
        window_start=date.fromisoformat(row["window_start"]),
        window_end=date.fromisoformat(row["window_end"]),
        duration_min=row["duration_min"],
        vibe=row["vibe"],
        budget=row["budget"],
        deadline_at=datetime.fromisoformat(row["deadline_at"]),
        status=PlanStatus(row["status"]),
        share_token=row["share_token"],
    )


def _db_error(error: APIError) -> str:
    """The short code our database functions raise, such as 'outside_window'."""
    return (error.message or "").strip()


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    url = f"{get_settings().supabase_url}/auth/v1/.well-known/jwks.json"
    return jwt.PyJWKClient(url, cache_keys=True, lifespan=3600)


class SupabaseBackend:
    is_demo = False
    supports_google = True

    # Sign-in

    def send_email_code(self, email: str) -> None:
        try:
            supabase_client.auth_client().auth.sign_in_with_otp(
                {"email": email, "options": {"should_create_user": True}}
            )
        except Exception as error:
            raise AuthError("could not send code") from error
        return None

    def verify_email_code(self, email: str, code: str) -> Session:
        try:
            result = supabase_client.auth_client().auth.verify_otp(
                {"email": email, "token": code, "type": "email"}
            )
        except Exception as error:
            raise AuthError("wrong code") from error
        return _session(result)

    def start_google_sign_in(self, redirect_to: str) -> tuple[str, str]:
        # PKCE: the client makes a one-time verifier. The caller keeps it until
        # the callback, a separate request, to prove it started this sign-in.
        storage = SyncMemoryStorage()
        client = supabase_client.auth_client(storage)
        oauth = client.auth.sign_in_with_oauth(
            {"provider": "google", "options": {"redirect_to": redirect_to}}
        )
        verifier = storage.get_item(f"{client.auth._storage_key}-code-verifier") or ""
        return oauth.url, verifier

    def finish_google_sign_in(self, code: str, verifier: str) -> Session:
        try:
            result = supabase_client.auth_client().auth.exchange_code_for_session(
                {"auth_code": code, "code_verifier": verifier}
            )
        except Exception as error:
            raise AuthError("could not finish Google sign-in") from error
        return _session(result)

    def refresh(self, refresh_token: str) -> Session:
        try:
            result = supabase_client.auth_client().auth.refresh_session(refresh_token)
        except Exception as error:
            raise AuthError("could not refresh") from error
        return _session(result)

    def verify_access_token(self, token: str) -> Claims | None:
        try:
            header = jwt.get_unverified_header(token)
            if header.get("alg") == "HS256":
                # Older projects sign with a shared secret we don't hold, so ask Supabase.
                user = supabase_client.auth_client().auth.get_user(token)
                if not user or not user.user:
                    return None
                claims = jwt.decode(token, options={"verify_signature": False})
            else:
                key = _jwks_client().get_signing_key_from_jwt(token)
                claims = jwt.decode(
                    token, key.key, algorithms=[header["alg"]], audience="authenticated"
                )
        except Exception:
            return None
        if not claims.get("sub"):
            return None
        return Claims(user_id=claims["sub"], email=claims.get("email"))

    # Profiles

    def get_own_profile(self, access_token: str, user_id: str) -> Profile | None:
        rows = (
            supabase_client.user_client(access_token)
            .table("profiles")
            .select("id, first_name, photo_path")
            .eq("id", user_id)
            .execute()
            .data
        )
        return Profile(**rows[0]) if rows else None

    def save_own_profile(self, access_token: str, user_id: str, first_name: str) -> None:
        supabase_client.user_client(access_token).table("profiles").upsert(
            {"id": user_id, "first_name": first_name, "is_18_plus": True}
        ).execute()

    # Photos. Storage has its own privacy rules (see the photos migration):
    # you write only inside your own folder, and read only photos of people
    # you could see the profile of.

    def set_own_photo(self, access_token: str, user_id: str, jpeg: bytes) -> str:
        client = supabase_client.user_client(access_token)
        bucket = client.storage.from_(PHOTO_BUCKET)
        old = self.get_own_profile(access_token, user_id)
        # A new name each time, so browsers never show a cached old photo.
        path = f"{user_id}/{uuid.uuid4()}.jpg"
        bucket.upload(path, jpeg, {"content-type": "image/jpeg"})
        client.table("profiles").update({"photo_path": path}).eq("id", user_id).execute()
        if old and old.photo_path:
            try:
                bucket.remove([old.photo_path])
            except Exception:
                pass  # a leftover file is harmless; the nightly cleanup can catch it
        return path

    def remove_own_photo(self, access_token: str, user_id: str) -> None:
        client = supabase_client.user_client(access_token)
        old = self.get_own_profile(access_token, user_id)
        if not old or not old.photo_path:
            return
        client.table("profiles").update({"photo_path": None}).eq("id", user_id).execute()
        client.storage.from_(PHOTO_BUCKET).remove([old.photo_path])

    def get_photo(self, access_token: str, user_id: str, photo_path: str) -> Photo:
        bucket = supabase_client.user_client(access_token).storage.from_(PHOTO_BUCKET)
        try:
            signed = bucket.create_signed_url(photo_path, PHOTO_LINK_SECONDS)
        except Exception as error:
            raise NotFound(photo_path) from error
        url = signed.get("signedURL") or signed.get("signedUrl")
        if not url:
            raise NotFound(photo_path)
        return Photo(url=url)

    # Groups. Row-level security hides groups the caller isn't in, so "not
    # found" and "not yours" look the same, which is what we want.

    def _db(self, access_token: str):
        return supabase_client.user_client(access_token)

    def _my_role(self, access_token: str, user_id: str, group_id: str) -> str | None:
        rows = (
            self._db(access_token)
            .table("group_members")
            .select("role")
            .eq("group_id", group_id)
            .eq("profile_id", user_id)
            .execute()
            .data
        )
        return rows[0]["role"] if rows else None

    def create_group(self, access_token: str, user_id: str, name: str) -> Group:
        row = self._db(access_token).rpc("create_group", {"p_name": name}).execute().data
        return Group(row["id"], row["name"], row["invite_slug"], "organizer")

    def my_groups(self, access_token: str, user_id: str) -> list[Group]:
        rows = (
            self._db(access_token)
            .table("group_members")
            .select("role, groups(id, name, invite_slug, created_at)")
            .eq("profile_id", user_id)
            .execute()
            .data
        )
        groups = [
            Group(r["groups"]["id"], r["groups"]["name"], r["groups"]["invite_slug"], r["role"])
            for r in rows
        ]
        return sorted(groups, key=lambda g: g.name)

    def get_group(self, access_token: str, user_id: str, group_id: str) -> Group:
        rows = (
            self._db(access_token)
            .table("groups")
            .select("id, name, invite_slug")
            .eq("id", group_id)
            .execute()
            .data
        )
        if not rows:
            raise NotFound(group_id)
        role = self._my_role(access_token, user_id, group_id)
        return Group(rows[0]["id"], rows[0]["name"], rows[0]["invite_slug"], role)

    def join_group(self, access_token: str, user_id: str, invite_slug: str) -> Group:
        try:
            group_id = (
                self._db(access_token).rpc("join_group", {"p_invite_slug": invite_slug}).execute()
            ).data
        except APIError as error:
            raise NotFound(invite_slug) from error
        return self.get_group(access_token, user_id, group_id)

    # Events and check-in

    def start_event(self, access_token, user_id, group_id, title, starts_at, location_text):
        try:
            row = (
                self._db(access_token)
                .rpc(
                    "start_event",
                    {
                        "p_group_id": group_id,
                        "p_title": title,
                        "p_starts_at": starts_at.isoformat(),
                        "p_location_text": location_text,
                    },
                )
                .execute()
                .data
            )
        except APIError as error:
            raise NotAllowed(group_id) from error
        return _event(row)

    def group_events(self, access_token: str, user_id: str, group_id: str) -> list[Event]:
        since = datetime.now(UTC) - timedelta(days=1)
        rows = (
            self._db(access_token)
            .table("events")
            .select(EVENT_COLUMNS)
            .eq("group_id", group_id)
            .gte("starts_at", since.isoformat())
            .order("starts_at")
            .execute()
            .data
        )
        return [_event(r) for r in rows]

    def get_event(self, access_token: str, user_id: str, event_id: str) -> Event:
        rows = (
            self._db(access_token)
            .table("events")
            .select(EVENT_COLUMNS)
            .eq("id", event_id)
            .execute()
            .data
        )
        if not rows:
            raise NotFound(event_id)
        return _event(rows[0])

    def check_in(self, access_token: str, user_id: str, qr_token: str) -> Event:
        db = self._db(access_token)
        try:
            # One database call checks the window, joins the group and checks in.
            db.rpc("check_in", {"p_qr_token": qr_token}).execute()
        except APIError as error:
            problem = _db_error(error)
            if problem in ("invalid_code", "outside_window", "profile_required"):
                raise CheckInError(problem) from error
            raise
        rows = db.table("events").select(EVENT_COLUMNS).eq("qr_token", qr_token).execute().data
        return _event(rows[0])

    def attendees(self, access_token: str, user_id: str, event_id: str) -> list[Attendee]:
        rows = (
            self._db(access_token)
            .table("check_ins")
            .select("profile_id, checked_in_at, profiles(first_name, photo_path)")
            .eq("event_id", event_id)
            .order("checked_in_at")
            .execute()
            .data
        )
        # Row-level security returns only the caller's own row to someone who
        # isn't checked in; treat that as not allowed, like the mock does.
        if not any(r["profile_id"] == user_id for r in rows):
            raise NotAllowed(event_id)
        return [
            Attendee(r["profile_id"], r["profiles"]["first_name"], r["profiles"]["photo_path"])
            for r in rows
            if r.get("profiles")
        ]

    # Connect. public.connect checks that you were both checked in, isn't
    # blocked, and isn't over the tap limit; see the connections migration.

    def connect(self, access_token, user_id, event_id, other_id):
        try:
            return (
                self._db(access_token)
                .rpc("connect", {"p_event_id": event_id, "p_to_id": other_id})
                .execute()
                .data
            )
        except APIError as error:
            raise NotAllowed(other_id) from error

    def connection_states(self, access_token: str, user_id: str) -> ConnectionStates:
        db = self._db(access_token)
        taps = db.table("connection_taps").select("to_id").execute().data
        pairs = db.table("connections").select("user_a, user_b, thread_id").execute().data
        threads = {
            (p["user_b"] if p["user_a"] == user_id else p["user_a"]): p["thread_id"] for p in pairs
        }
        tapped = frozenset(t["to_id"] for t in taps if t["to_id"] not in threads)
        return ConnectionStates(tapped=tapped, threads=threads)

    # Chat

    def inbox(self, access_token: str, user_id: str) -> list[InboxItem]:
        rows = self._db(access_token).rpc("my_inbox", {}).execute().data or []
        return [
            InboxItem(
                r["thread_id"],
                r["other_id"],
                r["other_name"],
                r["other_photo"],
                r["last_body"],
                datetime.fromisoformat(r["last_at"]),
                r["unread"],
            )
            for r in rows
        ]

    def get_thread(self, access_token: str, user_id: str, thread_id: str) -> Thread:
        rows = (
            self._db(access_token)
            .table("thread_members")
            .select("profile_id, profiles(first_name, photo_path)")
            .eq("thread_id", thread_id)
            .execute()
            .data
        )
        others = [r for r in rows if r["profile_id"] != user_id]
        # A profile hidden by a block comes back empty: treat the chat as gone.
        if len(others) == len(rows) or any(not r.get("profiles") for r in others):
            raise NotFound(thread_id)
        return Thread(
            thread_id,
            [
                Attendee(r["profile_id"], r["profiles"]["first_name"], r["profiles"]["photo_path"])
                for r in others
            ],
        )

    def messages(self, access_token: str, user_id: str, thread_id: str) -> list[Message]:
        rows = (
            self._db(access_token)
            .table("messages")
            .select("id, sender_id, body, created_at")
            .eq("thread_id", thread_id)
            .order("id", desc=True)
            .limit(100)
            .execute()
            .data
        )
        return [
            Message(r["id"], r["sender_id"], r["body"], datetime.fromisoformat(r["created_at"]))
            for r in reversed(rows)
        ]

    def send_message(self, access_token, user_id, thread_id, body):
        try:
            self._db(access_token).table("messages").insert(
                {"thread_id": thread_id, "sender_id": user_id, "body": body},
                returning=ReturnMethod.minimal,
            ).execute()
        except APIError as error:
            raise NotAllowed(thread_id) from error

    def mark_read(self, access_token: str, user_id: str, thread_id: str) -> None:
        self._db(access_token).table("thread_members").update(
            {"last_read_at": datetime.now(UTC).isoformat()}, returning=ReturnMethod.minimal
        ).eq("thread_id", thread_id).eq("profile_id", user_id).execute()

    # Safety

    def get_person(self, access_token: str, user_id: str, other_id: str) -> Attendee:
        rows = (
            self._db(access_token)
            .table("profiles")
            .select("id, first_name, photo_path")
            .eq("id", other_id)
            .execute()
            .data
        )
        if not rows:
            raise NotFound(other_id)
        return Attendee(rows[0]["id"], rows[0]["first_name"], rows[0]["photo_path"])

    def block(self, access_token: str, user_id: str, other_id: str) -> None:
        self._db(access_token).table("blocks").upsert(
            {"blocker_id": user_id, "blocked_id": other_id},
            ignore_duplicates=True,
            returning=ReturnMethod.minimal,
        ).execute()

    def report(self, access_token, user_id, other_id, reason, group_id):
        self._db(access_token).table("reports").insert(
            {
                "reporter_id": user_id,
                "reported_id": other_id,
                "reason": reason,
                "group_id": group_id,
            },
            returning=ReturnMethod.minimal,
        ).execute()

    # Plans. The plan functions in the plans migration check membership,
    # connections and deadlines; reads go through row-level security.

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
        try:
            row = (
                self._db(access_token)
                .rpc(
                    "create_plan",
                    {
                        "p_title": title,
                        "p_invitee_ids": list(invitee_ids),
                        "p_window_start": window_start.isoformat(),
                        "p_window_end": window_end.isoformat(),
                        "p_duration_min": duration_min,
                        "p_vibe": vibe,
                        "p_budget": budget,
                        "p_deadline_at": deadline_at.isoformat(),
                        "p_slot_starts": [s.isoformat() for s in slot_starts],
                    },
                )
                .execute()
                .data
            )
        except APIError as error:
            problem = _db_error(error)
            if problem == "not_a_connection":
                raise NotAllowed(problem) from error
            raise PlanError(problem) from error
        return _plan(row)

    def my_plans(self, access_token: str, user_id: str) -> list[Plan]:
        rows = (
            self._db(access_token)
            .table("plans")
            .select(PLAN_COLUMNS)
            .order("created_at", desc=True)
            .limit(50)
            .execute()
            .data
        )
        return [_plan(r) for r in rows]

    def get_plan(self, access_token: str, user_id: str, share_token: str) -> Plan:
        rows = (
            self._db(access_token)
            .table("plans")
            .select(PLAN_COLUMNS)
            .eq("share_token", share_token)
            .execute()
            .data
        )
        if not rows:
            raise NotFound(share_token)
        return _plan(rows[0])

    def plan_people(self, access_token, user_id, plan_id):
        rows = self._db(access_token).rpc("plan_people", {"p_plan_id": plan_id}).execute().data
        return [
            PlanPerson(
                r["profile_id"], r["first_name"], r["photo_path"], r["is_creator"], r["answered"]
            )
            for r in rows or []
        ]

    def plan_progress(self, access_token, user_id, plan_id):
        db = self._db(access_token)
        times = (
            db.table("plan_slots")
            .select("id, starts_at, ends_at")
            .eq("plan_id", plan_id)
            .order("starts_at")
            .execute()
            .data
        )
        counts = db.rpc("plan_slot_counts", {"p_plan_id": plan_id}).execute().data or []
        if not times or not counts:
            raise NotFound(plan_id)
        can = {c["slot_id"]: c["can_count"] for c in counts}
        slots = [
            PlanSlot(
                t["id"],
                datetime.fromisoformat(t["starts_at"]),
                datetime.fromisoformat(t["ends_at"]),
                can.get(t["id"]),
            )
            for t in times
        ]
        return PlanProgress(slots, counts[0]["answered_count"], counts[0]["invitee_count"])

    def my_answers(self, access_token, user_id, plan_id):
        db = self._db(access_token)
        invite = (
            db.table("plan_invitees")
            .select("responded_at")
            .eq("plan_id", plan_id)
            .eq("profile_id", user_id)
            .execute()
            .data
        )
        if not invite:
            raise NotFound(plan_id)
        if invite[0]["responded_at"] is None:
            return None
        rows = (
            db.table("slot_answers")
            .select("slot_id")
            .eq("plan_id", plan_id)
            .eq("profile_id", user_id)
            .eq("can_make_it", True)
            .execute()
            .data
        )
        return {r["slot_id"] for r in rows}

    def save_answers(self, access_token, user_id, plan_id, can_slot_ids):
        try:
            self._db(access_token).rpc(
                "save_answers", {"p_plan_id": plan_id, "p_can_slot_ids": list(can_slot_ids)}
            ).execute()
        except APIError as error:
            problem = _db_error(error)
            if problem == "plan_closed":
                raise PlanError(problem) from error
            raise NotAllowed(plan_id) from error

    def plan_preview(self, share_token: str) -> str | None:
        rows = (
            supabase_client.auth_client()
            .rpc("plan_preview", {"p_share_token": share_token})
            .execute()
            .data
        )
        return rows[0]["creator_first_name"] if rows else None
