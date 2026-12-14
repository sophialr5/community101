"""Who can upload, see and delete profile photos in Storage. Storage checks
these rules before it signs a photo link, so a photo is only as visible as the
profile it belongs to."""

import psycopg
import pytest

BUCKET = "profile-photos"


def upload(db, person, name):
    db.as_user(person)
    db.conn.execute("insert into storage.objects (bucket_id, name) values (%s, %s)", (BUCKET, name))


def visible_photos(db, person):
    db.as_user(person)
    return [r[0] for r in db.rows("select name from storage.objects order by name")]


def test_the_bucket_is_private(db):
    db.admin()
    assert db.one("select public from storage.buckets where id = %s", (BUCKET,)) == (False,)


def test_you_can_upload_and_see_your_own_photo(db):
    maya = db.make_person("Maya")
    upload(db, maya, f"{maya}/a.jpg")
    assert visible_photos(db, maya) == [f"{maya}/a.jpg"]


def test_you_cannot_upload_into_someone_elses_folder(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        upload(db, jo, f"{maya}/sneaky.jpg")


@pytest.mark.parametrize("name", ["loose.jpg", "not-a-uuid/a.jpg", "{me}/nested/a.jpg"])
def test_odd_file_names_are_refused(db, name):
    maya = db.make_person("Maya")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        upload(db, maya, name.format(me=maya))


def test_strangers_cannot_see_your_photo(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    upload(db, maya, f"{maya}/a.jpg")
    assert visible_photos(db, jo) == []


def test_people_checked_in_together_see_each_others_photos(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)
    db.check_in(maya, qr)
    db.check_in(jo, qr)
    upload(db, maya, f"{maya}/a.jpg")

    assert visible_photos(db, jo) == [f"{maya}/a.jpg"]


def test_a_group_member_who_missed_the_event_cannot_see_photos(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, slug = db.make_group(maya)
    _, qr = db.make_event(group_id)
    db.check_in(maya, qr)
    db.as_user(jo)
    db.rows("select public.join_group(%s)", (slug,))
    upload(db, maya, f"{maya}/a.jpg")

    assert visible_photos(db, jo) == []


def test_a_block_hides_photos_too(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)
    db.check_in(maya, qr)
    db.check_in(jo, qr)
    upload(db, maya, f"{maya}/a.jpg")

    db.as_user(maya)
    db.conn.execute(
        "insert into public.blocks (blocker_id, blocked_id) values (%s, %s)", (maya, jo)
    )
    assert visible_photos(db, jo) == []


def test_only_you_can_delete_your_photo(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    group_id, _ = db.make_group(maya)
    _, qr = db.make_event(group_id)
    db.check_in(maya, qr)
    db.check_in(jo, qr)
    upload(db, maya, f"{maya}/a.jpg")

    db.as_user(jo)
    db.conn.execute("delete from storage.objects")
    assert visible_photos(db, maya) == [f"{maya}/a.jpg"]

    db.as_user(maya)
    db.conn.execute("delete from storage.objects")
    assert visible_photos(db, maya) == []


def test_a_profile_can_only_point_at_its_own_folder(db):
    maya = db.make_person("Maya")
    jo = db.make_person("Jo")
    db.as_user(jo)
    db.conn.execute("update public.profiles set photo_path = %s where id = %s", (f"{jo}/a.jpg", jo))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.conn.execute(
            "update public.profiles set photo_path = %s where id = %s", (f"{maya}/a.jpg", jo)
        )
