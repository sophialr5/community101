"""Connect and chat privacy rules, checked in a real Postgres. See
tests/db/conftest.py for how to run these."""

import psycopg
import pytest


@pytest.fixture
def run(db):
    """Maya and Jo checked in to the same run. Sam is in the group but wasn't there."""
    maya, jo, sam = db.make_person("Maya"), db.make_person("Jo"), db.make_person("Sam")
    group_id, slug = db.make_group(maya)
    event_id, qr = db.make_event(group_id)
    db.check_in(maya, qr)
    db.check_in(jo, qr)
    db.as_user(sam)
    db.rows("select public.join_group(%s)", (slug,))
    db.admin()
    return maya, jo, sam, event_id


def connect(db, me, event_id, other):
    db.as_user(me)
    return db.one("select public.connect(%s, %s)", (event_id, other))[0]


def send(db, me, thread_id, body="hey!"):
    db.as_user(me)
    db.conn.execute(
        "insert into public.messages (thread_id, sender_id, body) values (%s, %s, %s)",
        (thread_id, me, body),
    )


def test_a_one_sided_tap_stays_private(db, run):
    maya, jo, _, event_id = run
    assert connect(db, maya, event_id, jo) is None

    db.as_user(jo)
    assert db.rows("select * from public.connection_taps") == []
    assert db.rows("select * from public.connections") == []
    db.as_user(maya)
    assert db.rows("select to_id from public.connection_taps") == [(jo,)]


def test_both_tapping_connects_and_opens_a_chat(db, run):
    maya, jo, _, event_id = run
    connect(db, maya, event_id, jo)
    thread_id = connect(db, jo, event_id, maya)
    assert thread_id is not None
    assert connect(db, maya, event_id, jo) == thread_id  # tapping again is harmless

    for person in (maya, jo):
        db.as_user(person)
        assert db.rows("select thread_id from public.connections") == [(thread_id,)]
        members = db.rows("select profile_id from public.thread_members order by profile_id")
        assert sorted(m[0] for m in members) == sorted([maya, jo])


def test_you_can_only_connect_with_people_from_your_event(db, run):
    maya, _, sam, event_id = run
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        connect(db, sam, event_id, maya)  # Sam wasn't there
    db.conn.rollback()


def test_you_cannot_connect_with_yourself(db, run):
    maya, _, _, event_id = run
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        connect(db, maya, event_id, maya)


def test_taps_cannot_be_inserted_directly(db, run):
    maya, jo, _, event_id = run
    db.as_user(maya)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.conn.execute(
            "insert into public.connection_taps (from_id, to_id, event_id) values (%s, %s, %s)",
            (maya, jo, event_id),
        )


def test_too_many_taps_are_refused(db, run):
    maya, _, _, event_id = run
    db.admin()
    for _ in range(30):
        other = db.make_person("Runner")
        db.conn.execute(
            "insert into public.connection_taps (from_id, to_id, event_id) values (%s, %s, %s)",
            (maya, other, event_id),
        )
    db.admin()
    _, jo, _, _ = run
    with pytest.raises(psycopg.errors.RaiseException, match="too_many_taps"):
        connect(db, maya, event_id, jo)


def test_connected_people_chat_and_nobody_else_reads_it(db, run):
    maya, jo, sam, event_id = run
    connect(db, maya, event_id, jo)
    thread_id = connect(db, jo, event_id, maya)

    send(db, maya, thread_id, "coffee after next week's run?")
    send(db, jo, thread_id, "yes!")

    db.as_user(jo)
    assert [r[0] for r in db.rows("select body from public.messages order by id")] == [
        "coffee after next week's run?",
        "yes!",
    ]
    db.as_user(sam)
    assert db.rows("select * from public.messages") == []
    assert db.rows("select * from public.threads") == []
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        send(db, sam, thread_id)


def test_you_cannot_send_as_someone_else(db, run):
    maya, jo, _, event_id = run
    connect(db, maya, event_id, jo)
    thread_id = connect(db, jo, event_id, maya)
    db.as_user(maya)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.conn.execute(
            "insert into public.messages (thread_id, sender_id, body) values (%s, %s, 'hi')",
            (thread_id, jo),
        )


def test_a_block_ends_the_chat_both_ways(db, run):
    maya, jo, _, event_id = run
    connect(db, maya, event_id, jo)
    thread_id = connect(db, jo, event_id, maya)
    send(db, maya, thread_id)

    db.as_user(jo)
    db.conn.execute(
        "insert into public.blocks (blocker_id, blocked_id) values (%s, %s)", (jo, maya)
    )
    for person in (maya, jo):
        db.as_user(person)
        assert db.rows("select * from public.messages") == []
        assert db.rows("select * from public.connections") == []
        assert db.rows("select * from public.my_inbox()") == []
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        send(db, maya, thread_id)


def test_inbox_shows_the_last_message_and_unread(db, run):
    maya, jo, _, event_id = run
    connect(db, maya, event_id, jo)
    thread_id = connect(db, jo, event_id, maya)
    # The whole test is one transaction, where now() never moves, so start
    # everyone's "last read" a minute back.
    db.admin()
    db.conn.execute("update public.thread_members set last_read_at = now() - interval '1 minute'")
    send(db, maya, thread_id, "see you sunday")

    db.as_user(jo)
    [(tid, other_id, name, _, body, _, unread)] = db.rows("select * from public.my_inbox()")
    assert (tid, other_id, name, body, unread) == (thread_id, maya, "Maya", "see you sunday", True)

    db.conn.execute(
        "update public.thread_members set last_read_at = now() + interval '1 second'"
        " where thread_id = %s and profile_id = %s",
        (thread_id, jo),
    )
    assert db.one("select unread from public.my_inbox()") == (False,)

    db.as_user(maya)  # your own message is never unread for you
    assert db.one("select unread from public.my_inbox()") == (False,)


def test_you_can_only_mark_your_own_thread_read(db, run):
    maya, jo, _, event_id = run
    connect(db, maya, event_id, jo)
    thread_id = connect(db, jo, event_id, maya)
    db.as_user(maya)
    changed = db.conn.execute(
        "update public.thread_members set last_read_at = now() where thread_id = %s", (thread_id,)
    ).rowcount
    assert changed == 1


def test_connections_still_see_each_other_after_check_ins_are_deleted(db, run):
    maya, jo, _, event_id = run
    connect(db, maya, event_id, jo)
    connect(db, jo, event_id, maya)
    db.admin()
    db.conn.execute("delete from public.check_ins")  # the one-year cleanup

    db.as_user(jo)
    assert {r[0] for r in db.rows("select first_name from public.profiles")} == {"Jo", "Maya"}
