"""Profile photos: cleaning up uploads, and who can see them (mock backend).
The same visibility rules are tested in the real database in tests/db."""

import re
from io import BytesIO

import pytest
from PIL import Image

from app.photos import MAX_UPLOAD_BYTES, PHOTO_SIZE, PhotoError, prepare_photo
from tests.test_groups_checkin import create_group, start_event

PHOTO_LINK = re.compile(r'src="(/photos/[^"]+)"')


def phone_photo(width=1200, height=800, fmt="JPEG", rotate_tag=None) -> bytes:
    """A photo with a GPS location and, optionally, a "turn me" tag, like a phone's."""
    image = Image.new("RGB", (width, height), (200, 80, 40))
    exif = Image.Exif()
    exif[0x8825] = {2: (40.0, 39.0, 46.0), 4: (73.0, 58.0, 9.0)}  # GPS latitude, longitude
    if rotate_tag:
        exif[0x0112] = rotate_tag
    out = BytesIO()
    image.save(out, fmt, exif=exif)
    return out.getvalue()


def test_photos_are_square_small_jpegs():
    with Image.open(BytesIO(prepare_photo(phone_photo()))) as image:
        assert image.format == "JPEG"
        assert image.size == (PHOTO_SIZE, PHOTO_SIZE)


def test_location_and_other_hidden_details_are_removed():
    original = phone_photo()
    with Image.open(BytesIO(original)) as image:
        assert image.getexif().get_ifd(0x8825)  # the test photo does have a location

    with Image.open(BytesIO(prepare_photo(original))) as image:
        assert len(image.getexif()) == 0
        assert "exif" not in image.info


def test_sideways_phone_photos_are_turned_upright():
    # Tag 6 means "rotate 90°": a tall photo stored as a wide one. Here the
    # wide image has a blue left half and a red right half. Upright, blue is on top.
    image = Image.new("RGB", (1200, 600), (255, 0, 0))
    image.paste((0, 0, 255), (0, 0, 600, 600))
    exif = Image.Exif()
    exif[0x0112] = 6
    out = BytesIO()
    image.save(out, "JPEG", exif=exif)

    with Image.open(BytesIO(prepare_photo(out.getvalue()))) as result:
        top_r, _, top_b = result.getpixel((PHOTO_SIZE // 2, 5))
        bottom_r, _, bottom_b = result.getpixel((PHOTO_SIZE // 2, PHOTO_SIZE - 5))
        assert top_b > top_r
        assert bottom_r > bottom_b


@pytest.mark.parametrize("fmt", ["PNG", "WEBP"])
def test_png_and_webp_are_accepted(fmt):
    assert prepare_photo(phone_photo(fmt=fmt))[:2] == b"\xff\xd8"  # a JPEG


@pytest.mark.parametrize(
    "data, message",
    [
        (b"", "Choose a photo"),
        (b"not an image at all", "isn't a photo"),
        (b"x" * (MAX_UPLOAD_BYTES + 1), "too big"),
    ],
)
def test_bad_uploads_are_refused(data, message):
    with pytest.raises(PhotoError, match=message):
        prepare_photo(data)


def upload(browser, data=None):
    return browser.post(
        "/profile/photo", files={"photo": ("me.jpg", data or phone_photo(), "image/jpeg")}
    )


def my_photo_link(browser):
    match = PHOTO_LINK.search(browser.get("/profile").text)
    return match.group(1) if match else None


def test_upload_shows_on_your_profile(person):
    maya = person("Maya")
    assert my_photo_link(maya) is None

    response = upload(maya)
    assert response.status_code == 303
    assert response.headers["location"] == "/profile?saved=photo"

    link = my_photo_link(maya)
    photo = maya.get(link)
    assert photo.status_code == 200
    assert photo.headers["content-type"] == "image/jpeg"
    assert "private" in photo.headers["cache-control"]


def test_a_bad_upload_shows_an_error(person):
    maya = person("Maya")
    response = upload(maya, b"not an image")
    assert response.status_code == 400
    assert "a photo we can read" in response.text


def test_a_new_photo_replaces_the_old_one(person):
    maya = person("Maya")
    upload(maya)
    first = my_photo_link(maya)
    upload(maya)
    second = my_photo_link(maya)

    assert first != second
    assert maya.get(first).status_code == 404
    assert maya.get(second).status_code == 200


def test_remove_photo(person):
    maya = person("Maya")
    upload(maya)
    link = my_photo_link(maya)

    assert maya.post("/profile/photo/remove").status_code == 303
    assert my_photo_link(maya) is None
    assert maya.get(link).status_code == 404


def test_people_at_the_same_event_see_each_others_photos(person):
    maya, jo, sam = person("Maya"), person("Jo"), person("Sam")
    upload(maya)
    link = my_photo_link(maya)
    group_id = create_group(maya)
    event_id, qr = start_event(maya, group_id)
    maya.get(f"/e/{qr}")

    # Sam hasn't checked in, so Maya's photo is hidden from Sam.
    assert sam.get(link).status_code == 404

    jo.get(f"/e/{qr}")
    assert link in jo.get(f"/events/{event_id}/people").text
    assert jo.get(link).status_code == 200


def test_photos_need_sign_in(person, mock_backend):
    from fastapi.testclient import TestClient

    from app.main import app

    maya = person("Maya")
    upload(maya)
    link = my_photo_link(maya)
    assert TestClient(app, follow_redirects=False).get(link).status_code == 303


@pytest.mark.parametrize("path", ["/photos/../etc/a.jpg", "/photos/abc/def.jpg"])
def test_odd_photo_addresses_are_not_found(person, path):
    assert person("Maya").get(path).status_code == 404


def test_change_your_name(person):
    maya = person("Maya")
    assert maya.post("/profile", data={"first_name": "  Maya R  "}).status_code == 303
    assert 'value="Maya R"' in maya.get("/profile").text
    assert maya.post("/profile", data={"first_name": " "}).status_code == 400
