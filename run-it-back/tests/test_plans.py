"""Plans: candidate times, starting a plan, answering, and who sees what
(mock backend). The same rules are tested in the real database in tests/db."""

import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.backends import PlanStatus
from app.plans import MAX_SLOTS, candidate_slots
from tests.test_connect_chat import at_the_run, profile_id

NYC = ZoneInfo("America/New_York")


# Candidate times


def test_evenings_and_weekends():
    # Fri Dec 18 to Sun Dec 20, 2026
    slots = candidate_slots(date(2026, 12, 18), date(2026, 12, 20), "both", NYC)
    labels = [s.strftime("%a %H:%M") for s in slots]
    assert labels == [
        "Fri 18:30",
        "Sat 10:00",
        "Sat 14:00",
        "Sat 18:30",
        "Sun 10:00",
        "Sun 14:00",
        "Sun 18:30",
    ]
    assert all(s.tzinfo is NYC for s in slots)


def test_weekends_only_and_evenings_only():
    week = (date(2026, 12, 14), date(2026, 12, 20))  # Mon to Sun
    weekends = candidate_slots(*week, "weekends", NYC)
    assert {s.strftime("%a") for s in weekends} == {"Sat", "Sun"}
    evenings = candidate_slots(*week, "evenings", NYC)
    assert len(evenings) == 7 and {s.strftime("%H:%M") for s in evenings} == {"18:30"}


def test_long_windows_are_capped():
    slots = candidate_slots(date(2026, 12, 1), date(2027, 1, 30), "both", NYC)
    assert len(slots) == MAX_SLOTS


# Starting and answering a plan


def connect(a, b, event_id, a_name, b_name):
    a.post(f"/events/{event_id}/connect/{profile_id(a, event_id, b_name)}")
    b.post(f"/events/{event_id}/connect/{profile_id(b, event_id, a_name)}")


def crew(person):
    """Maya is connected with Jo and Ana. Sam was at the run but isn't connected."""
    (maya, jo, ana, sam), event_id = at_the_run(person, "Maya", "Jo", "Ana", "Sam")
    ids = {name: profile_id(maya, event_id, name) for name in ("Jo", "Ana", "Sam")}
    connect(maya, jo, event_id, "Maya", "Jo")
    connect(maya, ana, event_id, "Maya", "Ana")
    return maya, jo, ana, sam, ids


def plan_form(invitees, **overrides):
    start = date.today() + timedelta(days=3)
    deadline = datetime.now(NYC) + timedelta(days=2)
    form = {
        "title": "Coffee after the run",
        "invitees": invitees,
        "when": "both",
        "window_start": start.isoformat(),
        "window_end": (start + timedelta(days=6)).isoformat(),
        "duration_min": "120",
        "vibe": "coffee",
        "budget": "1",
        "deadline_day": deadline.date().isoformat(),
        "deadline_time": deadline.strftime("%H:%M"),
    }
    return {**form, **overrides}


def start_plan(maya, ids, names=("Jo", "Ana")):
    response = maya.post("/plans/new", data=plan_form([ids[n] for n in names]))
    assert response.status_code == 303, response.text
    return response.headers["location"].split("?")[0]


def slot_ids(page):
    return re.findall(r'name="slot" value="([^"]+)"', page)


def test_the_form_lists_your_connections(person):
    maya, _, _, _, _ = crew(person)
    page = maya.get("/plans/new").text
    assert "Jo" in page and "Ana" in page and "Sam" not in page


def test_start_a_plan_and_everyone_invited_sees_it(person):
    maya, jo, ana, sam, ids = crew(person)
    link = start_plan(maya, ids)

    page = maya.get(link + "?started=1").text
    assert "Plan started" in page and "Coffee after the run" in page
    assert link in page  # the share link, for the creator
    assert len(slot_ids(page)) > 0

    for invitee in (jo, ana):
        page = invitee.get(link).text
        assert "When can you make it?" in page
        assert "Coffee after the run" in jo.get("/plans").text

    private = sam.get(link)
    assert private.status_code == 404
    assert "This plan is private" in private.text
    assert "Coffee" not in private.text


def test_you_can_only_invite_connections(person):
    maya, _, _, _, ids = crew(person)
    response = maya.post("/plans/new", data=plan_form([ids["Jo"], ids["Sam"]]))
    assert response.status_code == 400
    assert "only invite your connections" in response.text


def test_the_window_must_start_after_the_deadline(person):
    maya, _, _, _, ids = crew(person)
    late = (datetime.now(NYC) + timedelta(days=30)).date().isoformat()
    response = maya.post("/plans/new", data=plan_form([ids["Jo"]], deadline_day=late))
    assert response.status_code == 400
    assert "no times after the answer deadline" in response.text


def test_bad_form_input_is_refused(person):
    maya, _, _, _, ids = crew(person)
    assert maya.post("/plans/new", data=plan_form([])).status_code == 400
    assert maya.post("/plans/new", data=plan_form([ids["Jo"]], title=" ")).status_code == 400
    assert (
        maya.post("/plans/new", data=plan_form([ids["Jo"]], window_start="nope")).status_code == 400
    )


def test_answers_show_as_counts_and_only_the_creator_sees_who_replied(person):
    maya, jo, ana, _, ids = crew(person)
    link = start_plan(maya, ids)
    slots = slot_ids(jo.get(link).text)

    assert jo.post(f"{link}/answers", data={"slot": slots[:2]}).status_code == 303
    page = jo.get(link + "?saved=1").text
    assert "Your times are saved" in page
    assert "Update my times" in page
    assert page.count("checked") == 2
    assert "1 of 3 have answered" in page
    assert "No reply yet" not in page  # Jo can't see who hasn't answered

    creator_view = maya.get(link).text
    assert "No reply yet" in creator_view and "Answered" in creator_view
    # With one answer, a count would give away Jo's picks, so none show yet.
    assert "can make it" not in creator_view

    ana.post(f"{link}/answers", data={"slot": slots[1:2]})
    page = maya.get(link).text
    assert "2 can make it" in page and "1 can make it" in page


def test_answers_ignore_times_from_other_plans(person):
    maya, jo, _, _, ids = crew(person)
    link = start_plan(maya, ids)
    jo.post(f"{link}/answers", data={"slot": ["not-a-slot"]})
    maya.post(f"{link}/answers", data={"slot": []})
    assert "2 of 3 have answered" in maya.get(link).text
    assert "can make it" not in maya.get(link).text


def test_outsiders_cannot_answer(person):
    maya, _, _, sam, ids = crew(person)
    link = start_plan(maya, ids)
    assert sam.post(f"{link}/answers", data={"slot": []}).status_code == 404


def test_the_signed_out_preview_names_only_the_creator(person):
    from fastapi.testclient import TestClient

    from app.main import app

    maya, _, _, _, ids = crew(person)
    link = start_plan(maya, ids)
    with TestClient(app) as signed_out:
        preview = signed_out.get(link)
    assert preview.status_code == 200
    assert 'content="Maya invited you to plan a hangout"' in preview.text
    assert "Jo" not in preview.text and "Ana" not in preview.text
    assert "Coffee" not in preview.text
    assert f"/signin?next={link}" in preview.text


def test_plan_a_hangout_from_a_chat(person):
    maya, _, _, _, ids = crew(person)
    chats = re.findall(r'href="(/chat/[^"]+)"', maya.get("/connections").text)
    pages = " ".join(maya.get(chat).text for chat in chats)
    assert f"/plans/new?with={ids['Jo']}" in pages
    assert f"/plans/new?with={ids['Ana']}" in pages
    page = maya.get(f"/plans/new?with={ids['Jo']}").text
    assert re.search(rf'value="{ids["Jo"]}" checked', page)


def test_budget_is_stored_as_a_level(person, mock_backend):
    maya, _, _, _, ids = crew(person)
    link = start_plan(maya, ids)
    [plan] = [p for p in mock_backend._plans.values()]
    assert plan.budget == 1
    assert plan.status == PlanStatus.COLLECTING
    assert "coffee · $<br>" in maya.get(link).text.replace("\n", "")
    assert maya.post("/plans/new", data=plan_form([ids["Jo"]], budget="7")).status_code == 400
    response = maya.post("/plans/new", data=plan_form([ids["Jo"]], budget=""))
    assert response.status_code == 303
