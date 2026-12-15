"""The Supabase backend's data methods, run against a real Postgres through
PostgREST, the same API layer Supabase uses. This checks the Python calls and
the SQL together without needing a Supabase project.

Needs TEST_DATABASE_URL (see conftest.py) and POSTGREST_BIN pointing at a
PostgREST binary (https://github.com/PostgREST/postgrest/releases).
Skipped without them.
"""

import os
import socket
import subprocess
import time
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import jwt
import psycopg
import pytest
from postgrest import SyncPostgrestClient

from app import supabase_client
from app.backends import CheckInError, NotAllowed, NotFound
from app.backends.supabase import SupabaseBackend

JWT_SECRET = "test-secret-that-is-at-least-32-characters-long"
AUTHENTICATOR_PASSWORD = "authenticator-test-only"


@pytest.fixture(scope="module")
def rest_url(database_url, tmp_path_factory):
    binary = os.environ.get("POSTGREST_BIN")
    if not binary:
        pytest.skip("POSTGREST_BIN is not set")

    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(
            "do $$ begin if not exists (select from pg_roles where rolname = 'authenticator')"
            " then create role authenticator login noinherit; end if; end $$"
        )
        # CI's Postgres checks passwords over TCP, so the role needs one.
        conn.execute(f"alter role authenticator password '{AUTHENTICATOR_PASSWORD}'")
        conn.execute("grant anon, authenticated to authenticator")

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]

    db_uri = psycopg.conninfo.make_conninfo(
        database_url, user="authenticator", password=AUTHENTICATOR_PASSWORD
    )
    env = {
        **os.environ,
        "PGRST_DB_URI": db_uri,
        "PGRST_DB_SCHEMAS": "public",
        "PGRST_DB_ANON_ROLE": "anon",
        "PGRST_JWT_SECRET": JWT_SECRET,
        "PGRST_SERVER_PORT": str(port),
        "PGRST_SERVER_HOST": "127.0.0.1",
    }
    log_path = tmp_path_factory.mktemp("postgrest") / "postgrest.log"
    log = log_path.open("w")
    process = subprocess.Popen([binary], env=env, stdout=log, stderr=subprocess.STDOUT)
    url = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            if httpx.get(url, timeout=0.2).status_code == 200:  # schema cache loaded
                break
        except httpx.HTTPError:
            pass
        time.sleep(0.1)
    else:
        process.kill()
        process.wait(timeout=5)
        log.close()
        pytest.fail(f"PostgREST did not start:\n{log_path.read_text()[-2000:]}")

    yield url
    process.terminate()
    process.wait(timeout=5)
    log.close()


@pytest.fixture
def backend(rest_url, monkeypatch):
    pool = httpx.Client()

    def user_client(access_token):
        return SyncPostgrestClient(
            rest_url, headers={"Authorization": f"Bearer {access_token}"}, http_client=pool
        )

    monkeypatch.setattr(supabase_client, "user_client", user_client)
    yield SupabaseBackend()
    pool.close()


@pytest.fixture
def person(database_url, backend):
    """Makes a signed-up person with a profile; returns (user id, access token)."""

    def make(first_name):
        user_id = str(uuid.uuid4())
        with psycopg.connect(database_url, autocommit=True) as conn:
            conn.execute("insert into auth.users (id) values (%s)", (user_id,))
        token = jwt.encode(
            {"sub": user_id, "role": "authenticated", "aud": "authenticated"},
            JWT_SECRET,
            algorithm="HS256",
        )
        backend.save_own_profile(token, user_id, first_name)
        return user_id, token

    return make


def test_profile_round_trip(backend, person):
    maya, token = person("Maya")
    assert backend.get_own_profile(token, maya).first_name == "Maya"


def test_group_event_and_check_in(backend, person):
    maya, maya_token = person("Maya")
    jo, jo_token = person("Jo")

    group = backend.create_group(maya_token, maya, "Prospect Park Run Club")
    assert group.my_role == "organizer"
    assert [g.name for g in backend.my_groups(maya_token, maya)] == ["Prospect Park Run Club"]

    starts = datetime.now(UTC).replace(microsecond=0)
    event = backend.start_event(maya_token, maya, group.id, "Sunday run", starts, "Boathouse")
    again = backend.start_event(maya_token, maya, group.id, "Sunday run", starts, "Boathouse")
    assert again.qr_token == event.qr_token
    assert [e.id for e in backend.group_events(maya_token, maya, group.id)] == [event.id]

    with pytest.raises(NotFound):
        backend.get_group(jo_token, jo, group.id)

    assert backend.check_in(maya_token, maya, event.qr_token).id == event.id
    assert backend.check_in(jo_token, jo, event.qr_token).id == event.id
    names = [a.first_name for a in backend.attendees(jo_token, jo, event.id)]
    assert names == ["Maya", "Jo"]
    assert backend.get_group(jo_token, jo, group.id).my_role == "member"


def test_check_in_problems(backend, person):
    maya, token = person("Maya")
    group = backend.create_group(token, maya, "Early Birds")
    later = backend.start_event(
        token, maya, group.id, "Next week", datetime.now(UTC) + timedelta(days=7), None
    )

    with pytest.raises(CheckInError) as error:
        backend.check_in(token, maya, later.qr_token)
    assert error.value.problem == "outside_window"

    with pytest.raises(CheckInError) as error:
        backend.check_in(token, maya, "nope")
    assert error.value.problem == "invalid_code"


def test_non_attendees_cannot_see_the_list(backend, person):
    maya, maya_token = person("Maya")
    sam, sam_token = person("Sam")
    group = backend.create_group(maya_token, maya, "Night Owls")
    event = backend.start_event(maya_token, maya, group.id, "Run", datetime.now(UTC), None)
    backend.check_in(maya_token, maya, event.qr_token)
    backend.join_group(sam_token, sam, group.invite_slug)

    with pytest.raises(NotAllowed):
        backend.attendees(sam_token, sam, event.id)


def test_outsiders_cannot_start_events(backend, person):
    maya, maya_token = person("Maya")
    sam, sam_token = person("Sam")
    group = backend.create_group(maya_token, maya, "Closed Club")
    with pytest.raises(NotAllowed):
        backend.start_event(sam_token, sam, group.id, "Run", datetime.now(UTC), None)


def test_unknown_invite_link(backend, person):
    sam, token = person("Sam")
    with pytest.raises(NotFound):
        backend.join_group(token, sam, "not-a-real-link")


def test_connect_and_chat(backend, person):
    maya, maya_token = person("Maya")
    jo, jo_token = person("Jo")
    sam, sam_token = person("Sam")
    group = backend.create_group(maya_token, maya, "Chatty Runners")
    event = backend.start_event(maya_token, maya, group.id, "Run", datetime.now(UTC), None)
    backend.check_in(maya_token, maya, event.qr_token)
    backend.check_in(jo_token, jo, event.qr_token)

    assert backend.connect(maya_token, maya, event.id, jo) is None
    assert backend.connection_states(maya_token, maya).tapped == {jo}
    assert backend.connection_states(jo_token, jo).tapped == set()

    thread_id = backend.connect(jo_token, jo, event.id, maya)
    assert thread_id
    assert backend.connection_states(maya_token, maya).threads == {jo: thread_id}
    assert backend.connection_states(maya_token, maya).tapped == set()

    thread = backend.get_thread(maya_token, maya, thread_id)
    assert [p.first_name for p in thread.others] == ["Jo"]

    backend.send_message(maya_token, maya, thread_id, "coffee after the run?")
    [item] = backend.inbox(jo_token, jo)
    assert (item.other_name, item.last_body, item.unread) == (
        "Maya",
        "coffee after the run?",
        True,
    )
    backend.mark_read(jo_token, jo, thread_id)
    assert backend.inbox(jo_token, jo)[0].unread is False

    backend.send_message(jo_token, jo, thread_id, "yes!")
    assert [m.body for m in backend.messages(maya_token, maya, thread_id)] == [
        "coffee after the run?",
        "yes!",
    ]

    with pytest.raises(NotAllowed):
        backend.connect(sam_token, sam, event.id, maya)  # Sam wasn't there
    with pytest.raises(NotFound):
        backend.get_thread(sam_token, sam, thread_id)
    with pytest.raises(NotAllowed):
        backend.send_message(sam_token, sam, thread_id, "hi")
    assert backend.messages(sam_token, sam, thread_id) == []


def test_block_and_report(backend, person, database_url):
    maya, maya_token = person("Maya")
    jo, jo_token = person("Jo")
    group = backend.create_group(maya_token, maya, "Safe Runners")
    event = backend.start_event(maya_token, maya, group.id, "Run", datetime.now(UTC), None)
    backend.check_in(maya_token, maya, event.qr_token)
    backend.check_in(jo_token, jo, event.qr_token)

    assert backend.get_person(maya_token, maya, jo).first_name == "Jo"
    backend.report(maya_token, maya, jo, "Rude at the run", group.id)
    backend.block(maya_token, maya, jo)
    backend.block(maya_token, maya, jo)  # twice is harmless

    with pytest.raises(NotFound):
        backend.get_person(maya_token, maya, jo)
    with pytest.raises(NotFound):
        backend.get_person(jo_token, jo, maya)
    assert [a.first_name for a in backend.attendees(jo_token, jo, event.id)] == ["Jo"]
    with pytest.raises(NotAllowed):
        backend.connect(jo_token, jo, event.id, maya)

    with psycopg.connect(database_url) as conn:
        assert conn.execute(
            "select reason, group_id from public.reports where reporter_id = %s", (maya,)
        ).fetchone() == ("Rude at the run", uuid.UUID(group.id))


def test_plans(backend, person, monkeypatch, rest_url):
    from datetime import date

    from app.backends import PlanError, PlanStatus

    maya, maya_token = person("Maya")
    jo, jo_token = person("Jo")
    sam, sam_token = person("Sam")
    group = backend.create_group(maya_token, maya, "Planners")
    event = backend.start_event(maya_token, maya, group.id, "Run", datetime.now(UTC), None)
    for who, token in ((maya, maya_token), (jo, jo_token), (sam, sam_token)):
        backend.check_in(token, who, event.qr_token)
    backend.connect(maya_token, maya, event.id, jo)
    backend.connect(jo_token, jo, event.id, maya)

    deadline = datetime.now(UTC) + timedelta(days=2)
    starts = [deadline + timedelta(days=i + 1) for i in range(3)]
    args = (date.today(), date.today() + timedelta(days=7), 120, "coffee", 1, deadline, starts)
    with pytest.raises(NotAllowed):
        backend.create_plan(maya_token, maya, "Coffee", [jo, sam], *args)
    with pytest.raises(PlanError):
        backend.create_plan(maya_token, maya, "Coffee", [], *args)

    plan = backend.create_plan(maya_token, maya, "Coffee", [jo], *args)
    assert backend.get_plan(jo_token, jo, plan.share_token).id == plan.id
    assert plan.status is PlanStatus.COLLECTING
    assert [p.title for p in backend.my_plans(jo_token, jo)] == ["Coffee"]
    with pytest.raises(NotFound):
        backend.get_plan(sam_token, sam, plan.share_token)

    progress = backend.plan_progress(jo_token, jo, plan.id)
    assert (len(progress.slots), progress.answered, progress.invited) == (3, 0, 2)
    assert backend.my_answers(jo_token, jo, plan.id) is None

    backend.save_answers(jo_token, jo, plan.id, [progress.slots[0].id])
    assert backend.my_answers(jo_token, jo, plan.id) == {progress.slots[0].id}
    after = backend.plan_progress(maya_token, maya, plan.id)
    assert [s.can_count for s in after.slots] == [None, None, None]  # 1 answer: hidden
    assert after.answered == 1
    backend.save_answers(maya_token, maya, plan.id, [s.id for s in progress.slots[:2]])
    after = backend.plan_progress(jo_token, jo, plan.id)
    assert [s.can_count for s in after.slots] == [2, 1, 0]

    people = {p.first_name: p.answered for p in backend.plan_people(maya_token, maya, plan.id)}
    assert people == {"Maya": True, "Jo": True}
    people = {p.first_name: p.answered for p in backend.plan_people(jo_token, jo, plan.id)}
    assert people == {"Maya": None, "Jo": None}

    with pytest.raises(NotAllowed):
        backend.save_answers(sam_token, sam, plan.id, [])

    # The preview works signed out, through the anon role.
    with httpx.Client() as pool:
        anon = SyncPostgrestClient(rest_url, http_client=pool)
        monkeypatch.setattr(supabase_client, "auth_client", lambda: anon)
        assert backend.plan_preview(plan.share_token) == "Maya"
        assert backend.plan_preview("nope") is None
