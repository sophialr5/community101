"""Each privacy rule from the spec, checked by signing in as someone who should
or shouldn't see the data. See tests/db/conftest.py for how to run these."""

import psycopg
import pytest


def test_outsider_sees_nothing(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)
    db.check_in(maya, qr)

    db.as_user(jo)
    assert db.rows("select * from public.groups") == []
    assert db.rows("select * from public.events") == []
    assert db.rows("select * from public.check_ins") == []
    assert db.rows("select * from public.group_members") == []
    assert db.rows("select id from public.profiles") == [(jo,)]


def test_signed_out_visitors_are_refused(db):
    db.as_anon()
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.rows("select * from public.profiles")


def test_check_in_joins_the_group_and_returns_attendees(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)

    db.check_in(maya, qr)
    attendees = db.check_in(jo, qr)

    assert [row[1] for row in attendees] == ["Maya", "Jo"]
    db.as_user(jo)
    assert db.rows("select group_id, role from public.group_members") == [(group_id, "member")]


def test_checking_in_twice_is_harmless(db):
    maya = db.make_person("Maya")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)

    db.check_in(maya, qr)
    assert len(db.check_in(maya, qr)) == 1


@pytest.mark.parametrize("start_offset_hours", [1, -4])
def test_qr_code_only_works_near_the_event(db, hours, start_offset_hours):
    maya = db.make_person("Maya")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id, starts_at=hours(start_offset_hours))

    with pytest.raises(psycopg.errors.RaiseException, match="outside_window"):
        db.check_in(maya, qr)


def test_qr_code_opens_30_minutes_early(db, hours):
    maya = db.make_person("Maya")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id, starts_at=hours(0.4))

    assert len(db.check_in(maya, qr)) == 1


def test_unknown_qr_code_is_rejected(db):
    maya = db.make_person("Maya")
    with pytest.raises(psycopg.errors.NoDataFound, match="invalid_code"):
        db.check_in(maya, "not-a-real-token")


def test_check_in_needs_a_profile(db):
    maya = db.make_person("Maya")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)
    no_profile = "00000000-0000-0000-0000-000000000003"
    db.conn.execute("insert into auth.users (id) values (%s)", (no_profile,))

    with pytest.raises(psycopg.errors.RaiseException, match="profile_required"):
        db.check_in(no_profile, qr)


def test_attendees_only_see_their_own_event(db, hours):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    sam = db.make_person("Sam")
    group_id, _ = db.make_group(maya)
    _, saturday = db.make_event(group_id, starts_at=hours(-1), title="Saturday run")
    _, sunday = db.make_event(group_id, starts_at=hours(0), title="Sunday run")
    db.check_in(maya, saturday)
    db.check_in(jo, saturday)
    db.check_in(sam, sunday)

    db.as_user(sam)
    seen = {row[0] for row in db.rows("select profile_id from public.check_ins")}
    assert seen == {sam}
    assert db.rows("select first_name from public.profiles") == [("Sam",)]

    db.as_user(jo)
    seen = {row[0] for row in db.rows("select profile_id from public.check_ins")}
    assert seen == {maya, jo}


def test_a_block_hides_both_people_from_each_other(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)
    db.check_in(maya, qr)
    db.check_in(jo, qr)

    db.as_user(jo)
    db.conn.execute(
        "insert into public.blocks (blocker_id, blocked_id) values (%s, %s)", (jo, maya)
    )
    assert db.rows("select profile_id from public.check_ins") == [(jo,)]
    assert db.rows("select id from public.profiles") == [(jo,)]

    db.as_user(maya)
    assert db.rows("select profile_id from public.check_ins") == [(maya,)]
    assert db.rows("select * from public.blocks") == []  # blocks stay private
    assert [row[1] for row in db.check_in(maya, qr)] == ["Maya"]


def test_start_event_returns_the_same_qr_code_twice(db, hours):
    maya = db.make_person("Maya")
    group_id, _ = db.make_group(maya)
    starts = hours(1)

    db.as_user(maya)
    first = db.one("select id, qr_token from public.start_event(%s, 'Run', %s)", (group_id, starts))
    again = db.one("select id, qr_token from public.start_event(%s, 'Run', %s)", (group_id, starts))
    assert first == again


def test_only_members_can_start_an_event(db, hours):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)

    db.as_user(jo)
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="not_a_member"):
        db.rows("select * from public.start_event(%s, 'Run', %s)", (group_id, hours(1)))


def test_invite_link_joins_the_group(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, slug = db.make_group(maya)

    db.as_user(jo)
    assert db.one("select public.join_group(%s)", (slug,))[0] == group_id
    assert db.rows("select id from public.groups") == [(group_id,)]


def test_group_creator_is_the_organizer(db):
    maya = db.make_person("Maya")
    group_id, _ = db.make_group(maya)

    db.as_user(maya)
    assert db.rows("select role from public.group_members") == [("organizer",)]


def test_nobody_gets_the_full_member_list(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, slug = db.make_group(maya)
    db.as_user(jo)
    db.one("select public.join_group(%s)", (slug,))

    db.as_user(maya)
    assert db.rows("select profile_id from public.group_members") == [(maya,)]


def test_profiles_require_18_plus(db):
    db.admin()
    db.conn.execute("insert into auth.users (id) values ('00000000-0000-0000-0000-000000000001')")
    db.as_user("00000000-0000-0000-0000-000000000001")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.conn.execute(
            "insert into public.profiles (id, first_name, is_18_plus)"
            " values ('00000000-0000-0000-0000-000000000001', 'Kid', false)"
        )


def test_you_cannot_create_someone_elses_profile(db):
    maya = db.make_person("Maya")
    db.admin()
    db.conn.execute("insert into auth.users (id) values ('00000000-0000-0000-0000-000000000002')")
    db.as_user(maya)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.conn.execute(
            "insert into public.profiles (id, first_name, is_18_plus)"
            " values ('00000000-0000-0000-0000-000000000002', 'Fake', true)"
        )


def test_reports_are_private_to_the_reporter(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    sam = db.make_person("Sam")

    db.as_user(jo)
    db.conn.execute(
        "insert into public.reports (reporter_id, reported_id, reason) values (%s, %s, 'rude')",
        (jo, sam),
    )
    db.as_user(maya)
    assert db.rows("select * from public.reports") == []


def test_create_group_returns_the_group_and_makes_you_organizer(db):
    maya = db.make_person("Maya")
    db.as_user(maya)
    group_id, name = db.one("select id, name from public.create_group('Tuesday Track')")
    assert name == "Tuesday Track"
    assert db.rows("select group_id, role from public.group_members") == [(group_id, "organizer")]
