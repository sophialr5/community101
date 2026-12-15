"""Groups, events, the QR code and check-in, run against the mock backend."""

import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

NYC = ZoneInfo("America/New_York")


def create_group(browser, name="Prospect Park Run Club"):
    response = browser.post("/groups", data={"name": name})
    assert response.status_code == 303
    return response.headers["location"].rsplit("/", 1)[-1]


def start_event(browser, group_id, starts=None, title="Sunday run"):
    starts = starts or datetime.now(NYC)
    response = browser.post(
        f"/groups/{group_id}/events",
        data={
            "title": title,
            "day": starts.date().isoformat(),
            "start_time": starts.strftime("%H:%M"),
            "location": "Boathouse",
        },
    )
    assert response.status_code == 303
    event_id = response.headers["location"].split("/")[2]
    qr_page = browser.get(f"/events/{event_id}/qr")
    qr_token = re.search(r'href="/e/([^"]+)"', qr_page.text).group(1)
    return event_id, qr_token


def test_create_a_group_and_see_it_listed(person):
    maya = person("Maya")
    group_id = create_group(maya)
    page = maya.get("/groups")
    assert "Prospect Park Run Club" in page.text
    assert "Organizer" in page.text
    assert maya.get(f"/groups/{group_id}").status_code == 200


def test_outsiders_get_not_found_for_a_group(person):
    maya, sam = person("Maya"), person("Sam")
    group_id = create_group(maya)
    response = sam.get(f"/groups/{group_id}")
    assert response.status_code == 404
    assert "only for people in the group" in response.text


def test_invite_link_joins_the_group(person):
    maya, jo = person("Maya"), person("Jo")
    group_id = create_group(maya)
    slug = re.search(r"/g/([A-Za-z0-9_-]+)", maya.get(f"/groups/{group_id}").text).group(1)

    assert "Join the group" in jo.get(f"/g/{slug}").text
    response = jo.post(f"/g/{slug}/join")
    assert response.headers["location"] == f"/groups/{group_id}"
    assert "Prospect Park Run Club" in jo.get("/groups").text


def test_qr_page_shows_a_qr_code(person):
    maya = person("Maya")
    event_id, _ = start_event(maya, create_group(maya))
    page = maya.get(f"/events/{event_id}/qr")
    assert "<svg" in page.text
    assert "Sunday run" in page.text


def test_starting_the_same_event_twice_gives_the_same_qr(person):
    maya = person("Maya")
    group_id = create_group(maya)
    starts = datetime.now(NYC).replace(second=0, microsecond=0)
    assert start_event(maya, group_id, starts) == start_event(maya, group_id, starts)


def test_scanning_checks_you_in_and_shows_who_is_here(person):
    maya, jo = person("Maya"), person("Jo")
    group_id = create_group(maya)
    event_id, qr_token = start_event(maya, group_id)

    maya.get(f"/e/{qr_token}")
    response = jo.get(f"/e/{qr_token}")
    assert response.headers["location"] == f"/events/{event_id}/people"

    page = jo.get(f"/events/{event_id}/people")
    assert "2 checked in" in page.text
    assert "Maya" in page.text and "Jo" in page.text
    assert 'hx-trigger="every 10s"' in page.text
    assert "Prospect Park Run Club" in jo.get("/groups").text  # scanning joined the group


def test_attendee_list_is_only_for_people_who_checked_in(person):
    maya, sam = person("Maya"), person("Sam")
    group_id = create_group(maya)
    event_id, qr_token = start_event(maya, group_id)
    maya.get(f"/e/{qr_token}")

    assert sam.get(f"/events/{event_id}/people").status_code == 404
    assert sam.get(f"/events/{event_id}/people/list").status_code == 404


def test_qr_code_is_closed_far_from_the_event(person):
    maya = person("Maya")
    _, qr_token = start_event(
        maya, create_group(maya), starts=datetime.now(NYC) + timedelta(days=2)
    )
    response = maya.get(f"/e/{qr_token}")
    assert response.status_code == 400
    assert "Check-in for this event is closed" in response.text


def test_unknown_qr_code(person):
    maya = person("Maya")
    response = maya.get("/e/not-a-real-code")
    assert response.status_code == 400
    assert "isn&#39;t one we know" in response.text


def test_scanning_when_signed_out_comes_back_after_sign_in(person):
    from fastapi.testclient import TestClient

    from app.main import app

    stranger = TestClient(app, follow_redirects=False)
    response = stranger.get("/e/abc123")
    assert response.headers["location"] == "/signin?next=/e/abc123"


def test_scanning_without_a_profile_asks_for_one_first(person):
    from fastapi.testclient import TestClient

    from app.main import app

    browser = TestClient(app, follow_redirects=False)
    page = browser.post("/signin/email", data={"email": "new@example.com", "next": "/"})
    code = re.search(r"your code is <strong>(\d{6})</strong>", page.text).group(1)
    browser.post("/signin/verify", data={"email": "new@example.com", "code": code, "next": "/"})

    response = browser.get("/e/abc123")
    assert response.headers["location"] == "/profile/new?next=/e/abc123"


def test_every_page_has_a_way_back(person):
    maya = person("Maya")
    groups = maya.get("/groups").text
    assert 'aria-label="Your profile"' in groups  # top bar on every signed-in page
    assert '<a href="/groups" class="active"' in groups
    group_id = create_group(maya)
    event_id, qr = start_event(maya, group_id)
    maya.get(f"/e/{qr}")
    assert f'href="/groups/{group_id}">&larr; Group' in maya.get(f"/events/{event_id}/people").text


def test_signed_out_pages_have_no_top_bar(person):
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as browser:
        assert 'aria-label="Your profile"' not in browser.get("/signin").text
    assert 'aria-label="Your profile"' in person("Maya").get("/").text


def test_an_event_can_be_added_after_the_run(person):
    maya = person("Maya")
    group_id = create_group(maya)
    two_hours_ago = datetime.now(NYC) - timedelta(hours=2)
    event_id, qr = start_event(maya, group_id, starts=two_hours_ago)
    assert maya.get(f"/e/{qr}").status_code == 303  # still inside the 3-hour window


def test_an_event_whose_check_in_has_closed_is_refused(person):
    maya = person("Maya")
    group_id = create_group(maya)
    yesterday = datetime.now(NYC) - timedelta(days=1)
    response = maya.post(
        f"/groups/{group_id}/events",
        data={
            "title": "Yesterday's run",
            "day": yesterday.date().isoformat(),
            "start_time": yesterday.strftime("%H:%M"),
        },
    )
    assert response.status_code == 400
    assert "Check-in closes 3 hours after the start" in response.text


def test_the_qr_page_says_when_check_in_is_not_open_yet(person):
    maya = person("Maya")
    group_id = create_group(maya)
    event_id, _ = start_event(maya, group_id, starts=datetime.now(NYC) + timedelta(days=2))
    assert "Check-in isn" in maya.get(f"/events/{event_id}/qr").text
