# Snalp / Prog — MVP Spec

**Draft v2** · For: 5–10 friends within a 25-person Thursday morning run club (pilot) · Niche: outdoors & fitness · Platform: web · Builder: solo · Date: Aug 3, 2026

A calendar-native layer for one friend group's outdoor and fitness life: real run clubs, pickup games, and meetups around NYC, who's actually going this Thursday, and a one-tap way to get it onto everyone's Google Calendar — without asking "is anyone doing the run this week?" in the group chat for the hundredth time.

*Sections 1–9 below were revised Aug 3, 2026 to reflect the outdoors/fitness niche and calendar-native differentiation decided in §12–14. The original, broader-category draft is preserved in git history if you're tracking this file with version control.*

---

## 1. The problem, as stated

Planning with friends fails in four specific, compounding ways: everyone's busy and schedules don't visibly overlap; plans get made verbally and never make it onto anyone's calendar; coordinating across a group is high-friction; and — for something like the Thursday run club — nobody knows until the last minute whether it's actually happening or who's showing up. This is a real, felt problem — the kind you can validate honestly with a friend group of five to ten people instead of guessing at strangers' behavior.

## 2. What's promising, what's risky

Before scoping the build, worth being honest about which parts of the idea are load-bearing and which are scope creep dressed up as features.

**Why this holds up.** You're testing with a real group that already trusts each other and already has the coordination pain. That's the single biggest thing most social apps don't get for free — you're not solving a cold-start problem, you're solving a UX problem for people who'll answer your texts when something breaks. The "mark going → friends see it → one tap to calendar" loop is also a genuinely tight, single unit of value — it doesn't need the rest of the app to be useful. Niching into outdoors/fitness (§13) sharpens this further: a friend group that already does a shared activity together is about as close to solved-distribution as a pilot gets.

**Where it gets risky.** As written, this is five products stapled together: an event aggregator, a social feed, a calendar sync tool, a messaging app, and a matchmaking engine. Each is buildable alone; built together by one person before anyone's used it, none of them get built well. The Instagram-based community suggestion also has a real feasibility problem, not just a scope one — see below.

**The Instagram idea specifically won't work as described.** Meta locked down the Instagram Graph API's access to a user's follower/following list and mutual-connection data around 2018, in response to Cambridge Analytica. There's no supported way to pull "who does this person follow" or compute mutual friends from Instagram today, for any third-party app, regardless of budget. If cross-community matchmaking matters later, it'll need to be built from your own social graph (who's friends with whom *inside* the app) — not borrowed from Instagram's. Good news: since you're piloting with one existing group, you don't need this feature at all yet.

## 3. The one loop the MVP has to prove

Everything else is in service of this. If this loop doesn't get used twice by real friends in the pilot group, nothing downstream matters.

```
See this week's run/game/meetup → Mark "I'm in" for that date → See which friends are in too → Lands on your Google Calendar → Invite one more friend
```

This works the same way whether the activity is a standing weekly thing (the Thursday run club) or a one-off (a Sunday hike someone posts) — the loop looks identical either way; only the underlying data model (§7) tells them apart.

## 4. Feature scope

Split by what earns its place in the pilot versus what's true to the vision but would slow the first real test down.

### Ship in MVP
- Google OAuth login (doubles as calendar consent)
- Profile: name, upcoming "I'm in" list, activity interests, day-of-week availability. Built simpler than the original sketch: interests are the same fixed category set the Activities tab already filters by (fitness/outdoors/arts & culture/social/other), not a separate freeform tag taxonomy — matching is then trivial (an Activity's category is or isn't one you're interested in) instead of needing an unbuilt mapping between two different vocabularies. Both are passive signals on the Activities tab, not hard filters: interests highlight and sort matching Activities to the top, availability dims (not hides) Activities on days you've marked unavailable — see §6.
- Single community = the pilot friend group, joined by invite link
- Activities (recurring): manually/community-entered clubs & meetups — title, category, location, day of week + time
- Each recurring Activity generates a dated Occurrence every week that people actually mark "I'm in" against
- One-off Occurrences: manual posts ("anyone want to hike Sunday") plus a handful of Eventbrite-sourced races/festivals — secondary to the recurring content
- "I'm in" → writes an event to your Google Calendar for that date
- See which friends in the group are also "in" for that occurrence
- Only the Activity's organizer can edit weekly details or cancel a specific Occurrence (e.g., a rain cancellation) — everyone else just RSVPs
- One reverse-chron feed of who's in on what
- Like + reply on feed posts
- Invite-a-friend link per occurrence

### Deliberately cut for now
- Instagram integration / mutual-connection suggestions
- Icebreaker bot, cross-community matchmaking
- Reading friends' calendars for open-time matching
- Auto-created group chats for dinner reservations
- Post-event ratings
- Full 1:1 DM system (replies on posts cover it for now)
- Automated cross-category bundling (e.g. auto-suggesting brunch after a run) — happens organically through manual posts for now
- Sponsorships and subscription billing (direction set in §14, nothing built or charged during the pilot)
- Uploaded photos on Activities or Posts — profile pictures are free (pulled from the signed-in Google account), but attaching a photo to a run listing or a post is deferred. Architecture already has a plan for this that doesn't require a rewrite when it's built (see `architecture.md`, "Deferred: uploaded photos")
- Sign in with Apple — deferred entirely, not just Apple/iCloud calendar sync. Apple has no equivalent OAuth Calendar API a third-party web app can integrate with, so Apple sign-in without a calendar answer would let people into the app with no path to the core "I'm in → calendar" loop. Google-only login until there's a real plan for Apple (see `architecture.md`, "Deferred: Apple sign-in")
- Creating an Activity from scratch with no external link (decided post-launch, Aug 2026) — surfaced when asked whether ad hoc events ("drinks at Joe's, Friday 7pm") need a different flow from paste-link import. They would: there's currently no UI to type in a title/location/time and create an Activity directly, only paste-link import (needs an existing external page) and the original seed-script/manual-DB path. Decided the MVP stays scoped to **concrete** events — ones that already have some real existence, either curated/recurring or pasteable — rather than building free-form "make one up right now" creation now. Real, if narrow, consequence: until this is built, adding a brand-new recurring Activity (like the pilot's own Thursday run club) into a fresh deployment still needs either a real external listing to paste, or an assisted one-off database insert — not something the organizer can do fully unaided through the UI yet. Worth building next if the pilot shows people want to create things the app has no page for.
- Per-Activity visibility scoping / matching a source platform's real guest list (decided Aug 2026) — surfaced by the privacy question "what if the Partiful link is for a private party?" The app has no way to know who was actually invited on Partiful/Luma/Eventbrite, only who's a member of the one shared community — pasting a private link publishes it community-wide, not to a matching subset. Real fix (per-Activity invite lists, authorization changes across every read path) is a genuinely bigger feature than fits now, given the app's whole model today is deliberately "one community, everyone sees everything." Mitigated cheaply instead with an explicit confirmation at import time (see `architecture.md`, "External event import") rather than solving the underlying scoping problem.

Nothing in the "cut" list is wrong — it's mostly right, for a later version with more users and more communities. Building it before the core loop is proven just delays finding out if the core loop is proven.

## 5. Responding to the original MVP list

*Row 1 reflects the original, broader-category plan. It's been superseded by the outdoors/fitness niche decision in §13 — kept here rather than deleted so the reasoning stays visible.*

| Original item | Verdict | Notes |
|---|---|---|
| "Querying all the events — maybe don't start with SoulCycle/class-type stuff, just Eventbrite." | **Superseded (see §13)** | The niche pivot flips this: recurring, class-style activities (run clubs, pickup games) turned out to be exactly the right primary content, not something to avoid. Eventbrite now fills a secondary role — real one-off races and festivals — instead of being the backbone. |
| "Profile pref." | **Keep** | Interests + day-of-week availability, built as passive signals on the Activities tab (highlight/sort, dim) rather than a separate preference screen nobody revisits — see §4. Interests reuse the Activity category enum instead of a separate tag taxonomy, so matching an Activity to a preference is direct instead of needing an unbuilt mapping. |
| "Calling gcal API." | **Keep, narrowed** | Write-only in v1: pushing events you've marked "I'm in" onto your own calendar. Reading friends' calendars to auto-suggest open times is a real feature but a separate, harder one — needs its own consent flow. |
| "Mutations for scheduling event and adding to cal." | **Keep** | This is the spine of the app: marking "I'm in" writes both an attendance record and a calendar event in one action. |
| "Community suggested based on Insta." | **Cut** | Not just descoped — not currently buildable against Instagram's API (see above). Replace with an invite link for your one pilot group; revisit in-app-graph-based suggestions once there's more than one community. |
| "Seeing friends who [are going]." | **Keep** | Core to the loop — this is what makes an event feel worth going to versus just another listing. |

## 6. Screens

| Tab | What's on it |
|---|---|
| **Feed** | Reverse-chron: friends marking "I'm in" on this week's runs/games/meetups, manual posts, likes/replies |
| **Activities** | Recurring clubs & meetups (primary) plus one-off posts and races (secondary), filtered by day/time and category (built — see `build-tracker.md`, Aug 5, 2026). Two more passive signals from Profile (built same day): activities matching your interests are highlighted/sorted first, and activities on a day you've marked unavailable are dimmed (not hidden). A dedicated "friends going" filter isn't built; who's going is already visible on every card and the detail view, just not filterable down to "only where my friends are in" |
| **Profile** | Name, account info, your upcoming "I'm in" list, activity interests (category chips), day-of-week availability |
| **Group** | Members of the pilot community, invite link |

Messaging and Subscription tabs from the original sketch are dropped for the pilot — replies on posts substitute for messaging, and there's nothing to charge for yet.

## 7. Data model

| Entity | Key fields | Note |
|---|---|---|
| `User` | name, email, google_refresh_token, interested_categories | Refresh token scoped to Calendar write only. `interested_categories` reuses `Activity.category`'s enum rather than a separate freeform `Interest` taxonomy — see `architecture.md` Decision log |
| `Availability` | user_id, day_of_week, is_open | 7 possible rows per user; absence of a row for a day means available (soft default) |
| `Community` | name, invite_code | One row for the pilot; table exists so it isn't hardcoded |
| `Membership` | user_id, community_id | |
| `Activity` | title, category (fixed enum: `fitness`\|`outdoors`\|`arts_culture`\|`social`\|`other`), location, recurrence (`weekly`\|`one_off`), day_of_week (nullable), default_start_time (nullable, `HH:mm` NY wall-clock), source (`manual`\|`community`\|`eventbrite`\|`imported_link`), organizer_id (nullable), external_id (nullable, unique) | The club or meetup itself — e.g. "Thursday morning run club." `organizer_id` is the only user who can edit the Activity or its Occurrences, and is nullable for Eventbrite/paste-link-imported activities nobody in the app organizes. `category` started as freeform text, converted to a fixed enum once the Activities tab needed a real type filter (§6, `architecture.md` Decision log) |
| `Occurrence` | activity_id, date, starts_at, location_override (nullable), status (`scheduled`\|`cancelled`) | One dated instance of an Activity; what people actually mark "I'm in" against. `status` lets the organizer cancel a single week (rain, etc.) without deleting the recurring Activity |
| `Attendance` | user_id, occurrence_id, status, gcal_event_id | `gcal_event_id` links back for future edit/cancel sync |
| `Post` | user_id, body, occurrence_id (nullable) | Manual "anyone want to…" posts; can optionally spin up a one-off Occurrence |
| `Reply`, `Like` | user_id, post_id | |

## 8. Integration notes

**Google Calendar API.** Request the narrowest working scope — `calendar.events` (not full `calendar`) — and only ever *insert* events to the logged-in user's own calendar, one per Occurrence they mark "I'm in" for. Don't request read access to other users' calendars in v1; that's a separate consent conversation per person and isn't needed until the mutual-availability feature is built. Store the returned `gcal_event_id` per attendance row so a future "un-mark going" can delete the calendar event instead of leaving orphaned entries.

**Activity sourcing.** Recurring clubs and meetups are curated, not pulled from an API — Strava, RunClub, and similar platforms don't expose public data for a competing app to draw on, and manual curation is consistent with the trust-driven differentiation from §13 anyway. For the pilot, this means the run club's organizer enters the Thursday run once as a recurring Activity, and the app generates a new Occurrence every week from there — including the ability to cancel a specific week (rain, etc.) without touching the standing recurrence.

**Eventbrite API.** Now a secondary source: free tier, useful for filling in real one-off races, charity runs, and outdoor festivals around NYC, but no longer the backbone of the content the original draft assumed.

**One-off event sourcing, revised (Phase 8 build, Aug 2026).** Checked during the build: Eventbrite's public "search all events by location" API was restricted around 2019, and neither Luma nor Partiful offer a comparable public API either — Luma's is unofficial/undocumented, Partiful has none at all. None of the three actually support the "pull real events near NYC" plan this section originally assumed with a free key. Revised to two platform-agnostic mechanisms instead of chasing any one platform's API:
- **Paste-link import** (built): someone pastes a URL to an event they found — on Luma, Partiful, Eventbrite, anywhere — and the app fetches that single page's own public structured data (schema.org `Event` markup, or OpenGraph tags as a fallback; the same metadata a page publishes so it looks good when shared on iMessage/Twitter) to create a one-off Activity. One fetch of a page a real person chose to share, not bulk scraping. The person who pastes the link becomes its organizer (added after the birthday-invite use case surfaced that nobody could otherwise fix a typo or cancel their own imported event) — this is the one exception to "imported activities have no organizer" (Eventbrite-sourced ones still don't, since nobody in the app actually pasted those). Visibility is all-or-nothing within the one shared community, not a real guest list — the app doesn't know who was actually invited on Partiful/Luma/Eventbrite, only who's a member of your one pilot community.
- **Calendar-feed subscription** (direction only, not yet built — platform iCal availability needs verification first, same as the Eventbrite lesson): subscribe once to a community/organizer's public iCal feed (where one exists) so new events flow in automatically via the same daily cron already generating `WEEKLY` Activity occurrences, rather than needing someone to paste every individual link.

Eventbrite's actual bulk-search API integration (`src/lib/eventbrite/refresh-cache.ts`) is built but unwired pending real access verification — see `architecture.md` and `build-tracker.md` for the full detail.

**Suggested stack.** For a solo web build: Next.js on Vercel, Postgres via Supabase (also gives you auth if you don't want to hand-roll Google OAuth), a daily cron job that generates the next Occurrence for each recurring Activity and refreshes a light Eventbrite cache for one-off races. Nothing here needs to be fancy — the pilot's job is to test the loop, not the infrastructure.

## 9. How you'll know it's working

Since the pilot group already has a real standing activity, the bar is higher than "did anyone use it" — it's "did the app replace the group chat for something that already happens every week."

- Every pilot member sets at least one interest and touches availability once, in the first session
- The organizer enters the Thursday run as an Activity themselves, without you doing it for them — the clearest signal the tool beats texting the group
- At least half the pilot subset marks "I'm in" on that week's Occurrence in week one
- At least one week where someone decides whether to show up *based on the app* rather than asking in the group chat
- The "is anyone going?" question stops getting asked in the group chat at all by week three or four
- Someone in the pilot subset invites another member of the full 25-person run club who wasn't in the original pilot — a real, already-identified expansion pool, not a hypothetical one
- People keep marking "I'm in" on a second and third week without a reminder from you

If the second and third don't happen, the problem isn't the feature set — it's that the app isn't yet a better habit than the group chat, and that's worth diagnosing before building anything else.

## 10. Roadmap after the pilot

**Phase 1 — if the loop sticks: add friction-reducers**
Simple post-Occurrence rating (thumbs), lightweight 1:1 DMs, un-marking "going" cleans up the calendar entry.

**Phase 2 — group scheduling: the mutual-availability feature**
Read (not just write) friends' calendars, with explicit per-friend consent, to suggest open times for a group hang — fitness or otherwise. Auto-create the group chat once a time lands.

**Phase 3 — more than one group: multi-community + discovery**
Support communities beyond the pilot group. Build in-app-graph-based "people like you" suggestions using data you actually own (shared Activities attended, mutual in-app friends) instead of the Instagram approach.

**Phase 4 — monetization: only once there's real usage**
Execute the sponsorships + subscription plan from §14. Not worth building in detail before Phase 1–3 prove people want this.

## 11. Open decisions

**Name: Snalp or Prog?** Prog reads clearer at a glance ("programming" your week); Snalp has more personality but needs a beat of explanation ("plans, backwards"). Worth a quick gut-check with the pilot group rather than deciding solo.

**How strict should the day-of-week availability be?** Resolved: soft signal, not a hard filter — an unavailable day dims the Activity card rather than hiding it (§4, §6). Chosen over hiding because a hard filter risked someone missing a friend's activity just because they'd marked themselves unavailable that day, which matters more in a small friend-group pilot than a clean list.

**Public feed visibility for manual posts?** The original sketch mentioned "public or close friends only" — with one pilot community, that distinction doesn't exist yet. Worth explicitly deferring rather than half-building.

## 12. Market landscape & competitive gaps (research, Aug 2026)

Two existing categories each cover half of this idea:

**Shared-calendar / friend-availability apps.** [Howbout](https://howbout.app/) — 4.8★, 75k+ reviews, free — already does availability sharing, time-finding polls, group chat, a social calendar feed, and calendar overlay. [Raft](https://www.joinraft.com/) does the same for close friends/couples, with a likes/comments feed. This category is **crowded and well-executed**. If the pitch is "shared calendar for friends," Howbout already won that fight.

**Event discovery / ticketing apps.** [Fever](https://newsroom.feverup.com/en-US/250537-fever-and-dice-join-forces-to-build-a-live-entertainment-tech-powerhouse/), which acquired Dice in 2025 after a $100M raise, has deep NYC presence and personalized event discovery. Its "social" layer is outward sharing to Instagram/WhatsApp only — it has no concept of which of *your* friends are attending.

**The gap:** nobody sits at the intersection. Howbout tells you *when* friends are free. Fever tells you *what's* happening. Nobody tells you both in one native loop — a real event, plus who from your crew is already in. That's a sharper, more defensible wedge than "another shared calendar" — and it's the part of the original sketch (curated events + friends-going signal) that's actually open.

**Implication for scope:** the generic "find a time to hang out" polling feature is Howbout's territory and hard to win head-on. Worth leaning the wedge harder into curated real events + the friend-attendance signal, and treating open-ended availability polling as secondary, not core.

**Cautionary tale.** [IRL raised $200M and shut down](https://techcrunch.com/2023/06/26/irl-shut-down-fake-users/) after admitting 95% of its "20 million users" were bots — leadership chased growth numbers over real usage. Piloting with an actual friend group first, as planned, is the right antidote; don't trade it for vanity metrics later.

**Small lessons from user reviews, worth building in from day one:**
- Howbout users report notification overload in group settings, leading people to mute the app and miss events — default to conservative, batched notifications rather than one push per friend action.
- Raft reviewers flag the lack of a location field on posts as a real, recurring complaint — don't cut "where" even from the leanest manual-post version.

## 13. Niche wedge: outdoors & fitness (decided Aug 3, 2026)

**Competitive context, checked before committing.** Outdoors/fitness is not an empty category right now — it may be the most actively contested one. Strava shipped an [Events tab](https://press.strava.com/articles/strava-adds-race-and-club-event-discovery-elevating-community-led-training-during-peak-running-season) in July 2026 — discover group runs/rides/races, see who's going, RSVP, tailored by activity and location — on top of 1M+ clubs, 59% run-club membership growth in 2025, and 60% of event attendees returning monthly. [RunClub](https://apps.apple.com/ca/app/runclub-official-app/id6757130435), [LinkedUp](https://play.google.com/store/apps/details?id=com.linkeduplabs.app), [Pickup](https://www.pickupgames.app/), and [CorrerJuntos](https://www.correrjuntos.com/blog/en/meet-people-through-sports) are also live in this space. Decision: stay in this category anyway, but differentiate deliberately rather than compete on fitness-content breadth.

**Why it can still work.** Every incumbent above is activity-identity-first — you open Strava because you're "a runner." None of them put a Tuesday pickup game on the same calendar as Friday dinner with the same five friends, because their social graph is built around athletic identity, not an existing friend group. The wedge is "this fits into my actual week with my actual people," not "more fitness content."

**Concrete differentiation levers:**
- **Calendar-native across categories** — an RSVP writes to Google Calendar next to non-fitness plans (dinner, a concert). Strava competes for a feed; this app competes for the calendar.
- **Friend-group-first, not activity-first** — you don't need to identify as "a runner" to see your friend doing a run club Saturday, you just need to be their friend. Lowers the barrier that keeps casual, occasional people out of Strava clubs.
- **Cross-category bundling** — pairing a fitness meetup with what's already in scope (e.g., run club, then brunch after) is something single-sport apps structurally don't do.

**Reverses an earlier call:** Section 4 cut "recurring class tracking (Othership-style)" from the MVP on the assumption events would be mostly one-off, Eventbrite-sourced listings. Given this niche, recurring activities — run clubs, pickup games, climbing meetups — *are* the primary content type. That feature should be un-cut and treated as core: a recurring activity with a "mark going for this specific date" action, not a one-off event. Eventbrite becomes a secondary source (actual ticketed races, outdoor festivals), not the primary one. Sourcing for the pilot is realistically manual/community-submitted club schedules, not an API pull.

## 14. Monetization: sponsorships + subscription

**Sponsorships (pays the bills early, scales with trust):**
- Gear/apparel brands sponsoring a club listing or a brand-hosted event — the exact model Nike Run Club and Tracksmith already run with real-world run clubs, proven in this specific category.
- Local studios and gyms paying for featured placement to a trusted, engaged niche audience — outdoors/fitness has unusually high purchase intent (gear, memberships) behind that attention.
- Parks conservancies, running stores, and local orgs sponsoring recurring meetups directly.

**Subscription (once there's a second reason to pay):**
- Access to more than one community/friend-group, once multi-community ships (Roadmap Phase 3)
- Priority RSVP or capacity holds on popular recurring meetups — a real pain point once a club fills up. *Not validated by the pilot itself: the Thursday run club is come-one-come-all with no capacity limit, so this stays a hypothesis for other, higher-demand activities or communities until there's evidence people actually hit a cap.*
- Advanced filters (pace-matching, skill-level matching) that a broad, tracking-first tool like Strava is less likely to invest in for casual, non-tracked participants

**Sequencing:** no monetization during the friend-group pilot — Section 9's success metrics (real usage, retention) come first. Sponsorship conversations start once there's a real niche audience, roughly 50–200 engaged users in the outdoor/fitness niche. Subscription ships once there's a second community or feature worth paying for, not before.

---

*Drafted for a solo pilot build, testing with one real friend group before widening scope.*
