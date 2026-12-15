"""Connecting from the attendee list, then chatting (mock backend). The same
rules are tested in the real database in tests/db."""

import re

from tests.test_groups_checkin import create_group, start_event

HTMX = {"HX-Request": "true"}


def at_the_run(person, *names):
    """Everyone named checks in to one event; returns their browsers and the event id."""
    browsers = [person(name) for name in names]
    group_id = create_group(browsers[0])
    event_id, qr = start_event(browsers[0], group_id)
    for browser in browsers:
        browser.get(f"/e/{qr}")
    return browsers, event_id


def profile_id(browser, event_id, name):
    """The id behind someone's Connect button on the attendee list."""
    page = browser.get(f"/events/{event_id}/people").text
    return re.search(rf"{name}</span>.*?/connect/([0-9a-f-]+)\"", page, re.S).group(1)


def test_a_one_sided_tap_shows_requested_only_to_you(person):
    (maya, jo), event_id = at_the_run(person, "Maya", "Jo")
    jo_id = profile_id(maya, event_id, "Jo")

    response = maya.post(f"/events/{event_id}/connect/{jo_id}", headers=HTMX)
    assert response.status_code == 200
    assert "Requested" in response.text

    assert "Requested" not in jo.get(f"/events/{event_id}/people").text
    assert "No connections yet" in jo.get("/connections").text


def test_both_tapping_opens_a_chat(person):
    (maya, jo), event_id = at_the_run(person, "Maya", "Jo")
    maya.post(f"/events/{event_id}/connect/{profile_id(maya, event_id, 'Jo')}")
    response = jo.post(f"/events/{event_id}/connect/{profile_id(jo, event_id, 'Maya')}")
    assert response.status_code == 303

    chat_link = re.search(r'href="(/chat/[^"]+)"', jo.get(f"/events/{event_id}/people").text)
    assert chat_link
    chat = chat_link.group(1)
    assert chat in maya.get(f"/events/{event_id}/people").text

    assert maya.post(chat, data={"body": "  coffee after next week's run?  "}).status_code == 303
    inbox = jo.get("/connections").text
    assert "Maya" in inbox and "coffee after next week" in inbox
    assert 'aria-label="unread"' in inbox

    page = jo.get(chat).text
    assert "coffee after next week" in page
    assert 'aria-label="unread"' not in jo.get("/connections").text  # opening it marks it read

    reply = jo.post(chat, data={"body": "yes!"}, headers=HTMX)
    assert reply.status_code == 200
    assert "yes!" in reply.text and "<html" not in reply.text  # just the messages

    assert "yes!" in maya.get(f"{chat}/messages").text


def test_outsiders_cannot_read_or_write_a_chat(person):
    (maya, jo, sam), event_id = at_the_run(person, "Maya", "Jo", "Sam")
    maya.post(f"/events/{event_id}/connect/{profile_id(maya, event_id, 'Jo')}")
    jo.post(f"/events/{event_id}/connect/{profile_id(jo, event_id, 'Maya')}")
    chat = re.search(r'href="(/chat/[^"]+)"', maya.get("/connections").text).group(1)

    assert sam.get(chat).status_code == 404
    assert sam.get(f"{chat}/messages").status_code == 404
    assert sam.post(chat, data={"body": "hi"}).status_code == 404


def test_you_can_only_connect_with_people_from_your_event(person):
    (maya, jo), event_id = at_the_run(person, "Maya", "Jo")
    jo_id = profile_id(maya, event_id, "Jo")
    sam = person("Sam")
    assert sam.post(f"/events/{event_id}/connect/{jo_id}").status_code == 404


def test_empty_and_overlong_messages_are_refused(person):
    (maya, jo), event_id = at_the_run(person, "Maya", "Jo")
    maya.post(f"/events/{event_id}/connect/{profile_id(maya, event_id, 'Jo')}")
    jo.post(f"/events/{event_id}/connect/{profile_id(jo, event_id, 'Maya')}")
    chat = re.search(r'href="(/chat/[^"]+)"', maya.get("/connections").text).group(1)

    assert maya.post(chat, data={"body": "   "}).status_code == 400
    assert maya.post(chat, data={"body": "x" * 2001}).status_code == 400
    assert "No messages yet" in maya.get(chat).text


def test_messages_are_escaped(person):
    (maya, jo), event_id = at_the_run(person, "Maya", "Jo")
    maya.post(f"/events/{event_id}/connect/{profile_id(maya, event_id, 'Jo')}")
    jo.post(f"/events/{event_id}/connect/{profile_id(jo, event_id, 'Maya')}")
    chat = re.search(r'href="(/chat/[^"]+)"', maya.get("/connections").text).group(1)

    maya.post(chat, data={"body": "<script>alert(1)</script>"})
    page = jo.get(chat).text
    assert "<script>alert(1)" not in page
    assert "&lt;script&gt;" in page
