"""Blocking and reporting (mock backend). The database's own block rules are
tested in tests/db."""

import re

from tests.test_connect_chat import at_the_run, profile_id


def connected(person):
    (maya, jo, sam), event_id = at_the_run(person, "Maya", "Jo", "Sam")
    jo_id = profile_id(maya, event_id, "Jo")
    maya.post(f"/events/{event_id}/connect/{jo_id}")
    jo.post(f"/events/{event_id}/connect/{profile_id(jo, event_id, 'Maya')}")
    chat = re.search(r'href="(/chat/[^"]+)"', maya.get("/connections").text).group(1)
    return maya, jo, sam, event_id, jo_id, chat


def test_the_safety_page_is_linked_from_the_list_and_the_chat(person):
    maya, _, _, event_id, jo_id, chat = connected(person)
    link = f"/people/{jo_id}/safety"
    assert link in maya.get(f"/events/{event_id}/people").text
    assert link in maya.get(chat).text
    assert "Block Jo" in maya.get(f"{link}?event={event_id}").text


def test_blocking_hides_both_people_everywhere(person):
    maya, jo, _, event_id, jo_id, chat = connected(person)
    page = maya.post(f"/people/{jo_id}/block")
    assert "You blocked Jo" in page.text

    assert "Jo" not in maya.get(f"/events/{event_id}/people").text
    assert "Maya" not in jo.get(f"/events/{event_id}/people").text
    assert "No connections yet" in maya.get("/connections").text
    assert "No connections yet" in jo.get("/connections").text
    assert maya.get(chat).status_code == 404
    assert jo.get(chat).status_code == 404
    assert jo.post(chat, data={"body": "hello?"}).status_code == 404
    assert maya.get(f"/people/{jo_id}/safety").status_code == 404


def test_a_report_is_saved_with_the_group_and_can_block(person, mock_backend):
    maya, jo, _, event_id, jo_id, _ = connected(person)
    page = maya.post(
        f"/people/{jo_id}/report",
        data={"reason": "Made me uncomfortable", "event": event_id, "also_block": "true"},
    )
    assert "Thanks for telling us" in page.text
    [saved] = mock_backend.reports
    assert saved["reported"] == jo_id
    assert saved["reason"] == "Made me uncomfortable"
    assert saved["group"] is not None
    assert "Jo" not in maya.get(f"/events/{event_id}/people").text


def test_a_report_without_a_reason_is_refused(person):
    maya, _, _, _, jo_id, _ = connected(person)
    assert maya.post(f"/people/{jo_id}/report", data={"reason": "  "}).status_code == 400


def test_you_cannot_block_or_report_strangers(person):
    _, _, _, _, jo_id, _ = connected(person)
    stranger = person("Lee")
    assert stranger.get(f"/people/{jo_id}/safety").status_code == 404
    assert stranger.post(f"/people/{jo_id}/block").status_code == 404
    assert stranger.post(f"/people/{jo_id}/report", data={"reason": "x"}).status_code == 404
