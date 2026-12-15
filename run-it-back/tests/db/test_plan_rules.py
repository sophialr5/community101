"""Plan privacy rules, checked in a real Postgres. See tests/db/conftest.py."""

from datetime import UTC, date, datetime, timedelta

import psycopg
import pytest


@pytest.fixture
def crew(db):
    """Maya is connected with Jo and Ana. Sam was at the run but isn't connected."""
    people = {n: db.make_person(n) for n in ("Maya", "Jo", "Ana", "Sam")}
    group_id, _ = db.make_group(people["Maya"])
    event_id, qr = db.make_event(group_id)
    for person in people.values():
        db.check_in(person, qr)
    for other in ("Jo", "Ana"):
        for a, b in ((people["Maya"], people[other]), (people[other], people["Maya"])):
            db.as_user(a)
            db.rows("select public.connect(%s, %s)", (event_id, b))
    db.admin()
    return people


def slots(n=3):
    first = datetime.now(UTC).replace(microsecond=0) + timedelta(days=3)
    return [first + timedelta(days=i) for i in range(n)]


def create_plan(db, creator, invitees, slot_starts=None, deadline=None):
    db.as_user(creator)
    today = date.today()
    row = db.one(
        "select id, share_token from public.create_plan("
        "  %s, %s, %s, %s, 120, 'coffee', 1::smallint, %s, %s)",
        (
            "Coffee after the run",
            list(invitees),
            today + timedelta(days=3),
            today + timedelta(days=10),
            deadline or datetime.now(UTC) + timedelta(days=2),
            slot_starts or slots(),
        ),
    )
    db.admin()
    return row


def test_plan_is_visible_only_to_people_in_it(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"], crew["Ana"]])
    for name in ("Maya", "Jo", "Ana"):
        db.as_user(crew[name])
        assert db.rows("select id from public.plans") == [(plan_id,)]
        assert len(db.rows("select id from public.plan_slots")) == 3
    db.as_user(crew["Sam"])
    assert db.rows("select * from public.plans") == []
    assert db.rows("select * from public.plan_slots") == []
    assert db.rows("select * from public.plan_people(%s)", (plan_id,)) == []
    assert db.rows("select * from public.plan_slot_counts(%s)", (plan_id,)) == []


def test_you_can_only_invite_connections(db, crew):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        create_plan(db, crew["Maya"], [crew["Jo"], crew["Sam"]])


def test_a_plan_needs_someone_else(db, crew):
    with pytest.raises(psycopg.errors.RaiseException, match="invitee_count"):
        create_plan(db, crew["Maya"], [crew["Maya"]])


def test_times_must_be_after_the_deadline(db, crew):
    soon = [datetime.now(UTC) + timedelta(hours=1)]
    with pytest.raises(psycopg.errors.RaiseException, match="slots_before_deadline"):
        create_plan(db, crew["Maya"], [crew["Jo"]], slot_starts=soon)


def test_answers_are_private_and_only_counts_are_shared(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"], crew["Ana"]])
    db.as_user(crew["Jo"])
    slot_ids = [r[0] for r in db.rows("select id from public.plan_slots order by starts_at")]
    db.rows("select public.save_answers(%s, %s)", (plan_id, slot_ids[:2]))
    db.as_user(crew["Ana"])
    db.rows("select public.save_answers(%s, %s)", (plan_id, slot_ids[1:2]))

    db.as_user(crew["Ana"])
    assert {r[0] for r in db.rows("select profile_id from public.slot_answers")} == {crew["Ana"]}
    counts = db.rows(
        "select slot_id, can_count, answered_count, invitee_count from public.plan_slot_counts(%s)",
        (plan_id,),
    )
    assert [(c[1], c[2], c[3]) for c in counts] == [(1, 2, 3), (2, 2, 3), (0, 2, 3)]


def test_only_the_creator_sees_who_has_answered(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"], crew["Ana"]])
    db.as_user(crew["Jo"])
    db.rows("select public.save_answers(%s, '{}')", (plan_id,))

    db.as_user(crew["Maya"])
    people = {r[1]: r[4] for r in db.rows("select * from public.plan_people(%s)", (plan_id,))}
    assert people == {"Maya": False, "Jo": True, "Ana": False}

    db.as_user(crew["Ana"])
    people = {r[1]: r[4] for r in db.rows("select * from public.plan_people(%s)", (plan_id,))}
    assert people == {"Maya": None, "Jo": None, "Ana": None}
    assert db.rows("select profile_id from public.plan_invitees") == [(crew["Ana"],)]


def test_answering_again_replaces_your_answers(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"]])
    db.as_user(crew["Jo"])
    slot_ids = [r[0] for r in db.rows("select id from public.plan_slots order by starts_at")]
    db.rows("select public.save_answers(%s, %s)", (plan_id, slot_ids))
    db.rows("select public.save_answers(%s, %s)", (plan_id, slot_ids[:1]))
    answers = db.rows("select can_make_it from public.slot_answers order by can_make_it desc")
    assert answers == [(True,), (False,), (False,)]


def test_outsiders_cannot_answer(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"]])
    db.as_user(crew["Sam"])
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.rows("select public.save_answers(%s, '{}')", (plan_id,))


def test_plans_cannot_be_written_directly(db, crew):
    db.as_user(crew["Maya"])
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.conn.execute(
            "insert into public.plans (creator_id, title, window_start, window_end,"
            " duration_min, deadline_at) values (%s, 'x', now(), now(), 60, now())",
            (crew["Maya"],),
        )


def test_the_link_preview_shows_only_the_creators_first_name(db, crew):
    _, share_token = create_plan(db, crew["Maya"], [crew["Jo"]])
    db.as_anon()
    assert db.rows("select * from public.plan_preview(%s)", (share_token,)) == [("Maya",)]
    assert db.rows("select * from public.plan_preview('nope')") == []
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.rows("select * from public.plans")


def test_blocked_people_drop_out_of_the_people_list(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"], crew["Ana"]])
    db.as_user(crew["Jo"])
    db.conn.execute(
        "insert into public.blocks (blocker_id, blocked_id) values (%s, %s)",
        (crew["Jo"], crew["Ana"]),
    )
    names = [r[1] for r in db.rows("select * from public.plan_people(%s)", (plan_id,))]
    assert names == ["Maya", "Jo"]


def test_counts_stay_hidden_until_half_have_answered(db, crew):
    plan_id, _ = create_plan(db, crew["Maya"], [crew["Jo"], crew["Ana"]])
    db.as_user(crew["Jo"])
    slot_ids = [r[0] for r in db.rows("select id from public.plan_slots order by starts_at")]
    db.rows("select public.save_answers(%s, %s)", (plan_id, slot_ids[:1]))
    counts = db.rows("select can_count from public.plan_slot_counts(%s)", (plan_id,))
    assert counts == [(None,), (None,), (None,)]
