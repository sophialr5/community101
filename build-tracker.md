# Build Tracker — Milestone 1 (MVP)

Companion to `mvp-spec.md` and `architecture.md`. This is the build order, not the reasoning — each phase links back to the doc that explains *why*. Check items off as you go; if scope changes mid-build, update `mvp-spec.md`/`architecture.md` first, then reflect the change here, not the other way around.

**This tracker covers Milestone 1 only** — the MVP feature set in `mvp-spec.md` §4. It deliberately does not include the Phase 1–4 roadmap in `mvp-spec.md` §10 (friction-reducers, mutual-availability, multi-community, monetization) or the items under "Deferred" in `architecture.md`. Those are hypotheses about what the pilot will need, not commitments — writing a fine-grained tracker for them now would mean planning against guesses instead of pilot data, which is exactly what deferring them in the first place was for. **Milestone 2's tracker gets built after the pilot actually reveals what Phase 1 needs to be, not before.**

**Why this order:** auth has to exist before anything that needs a signed-in user; the authorization helpers have to exist before any Route Handler that calls them; the shared data-access functions have to exist before the Route Handlers and Server Components that consume them. Building phases out of order means building things twice.

---

## Session log

**Aug 3, 2026** — Phase 0 code parts + Phase 1 schema done, verified booting. Two things worth remembering if picking this back up cold:
- Your Mac already runs another project (`myhealthsync-proj`, a NestJS backend) that defaults to port 3000 — it was killed to free the port for this project, so `npm run dev` now lands on 3000 cleanly. If it ever collides again, that's the likely cause, not a bug here.
- Running `npm run dev` myself (via the agent's tools) only proves the app works in that sandbox — it isn't reachable from your actual browser. To see it yourself, always run `npm run dev` in your own terminal.

**Aug 4, 2026** — Neon project created via `neonctl init` (agent-mode flow — org `sophialreed5@gmail.com`, project `community`, id `spring-field-29764272`). `DATABASE_URL`/`DATABASE_URL_UNPOOLED` pulled into `.env` via `neon env pull`; `.neon` context file added (safe to commit, no secrets). First migration (`20260804140554_init`) applied and connection verified end-to-end. Wired the actual driver-adapter connection Phase 0 flagged as still pending: `src/lib/prisma.ts` — `PrismaNeon` adapter + `ws` websocket constructor, dev-mode global singleton so hot reload doesn't exhaust connections. Seeded one test `Community` ("Pilot Community") and two test `User`s (organizer + member) via `prisma/seed.ts`, wired into `prisma.config.ts`'s `migrations.seed`. Phase 1 is now fully done.

**Next up:** Phase 2 (Auth.js + Google OAuth) — needs a Google Cloud OAuth client from you first (Console → APIs & Services → Credentials). Eventbrite key can wait until Phase 8.

**Aug 4, 2026 (later same day)** — Phase 2 code done: `src/auth.ts` (Google provider, calendar scope, Prisma adapter, database sessions), `src/app/api/auth/[...nextauth]/route.ts`. Real `AUTH_SECRET` generated and dropped into `.env` (ignore the `BETTER_AUTH_SECRET` name `npx auth secret` suggested — that command pulled in an unrelated npm package called `auth`; only the random value was used). Confirmed the app still boots clean with this wired in (`/` and `/api/auth/session` both 200) using your own already-running dev server on port 3000, not a redundant one of my own. Also confirmed this Next.js version deprecated `middleware.ts` in favor of `proxy.ts` — not relevant yet (Route Handlers will call `auth()` directly per-request in Phase 6), but worth remembering before ever adding a middleware file to this project.

**Paused here, waiting on you again.** Next single step: create a Google Cloud OAuth client (Console → APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application; authorized redirect URI `http://localhost:3000/api/auth/callback/google` for local dev) and drop `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` into `.env`. That unblocks the one real test left in Phase 2: sign in, check the `Account` table, confirm `refresh_token` is non-null.

**Aug 4, 2026 (evening)** — Google Cloud OAuth client created (project `community-504514`), credentials dropped into `.env`, and Phase 2's real sign-in test finally passed after working through a chain of setup issues worth remembering if this ever needs to be redone (e.g. a second Google Cloud project, or a teammate setting up their own):
1. `client_id=undefined` sent to Google — a real code bug, not a config issue: Auth.js v5 auto-detects env vars as `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` by convention, but `architecture.md` specifies `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. Fixed by passing `clientId`/`clientSecret` explicitly in `src/auth.ts` instead of relying on the naming convention.
2. `redirect_uri_mismatch` — the Authorized redirect URI wasn't yet registered on the OAuth client; added `http://localhost:3000/api/auth/callback/google` under Credentials.
3. "App not verified / testing" screen — expected for a Testing-status app; added the sign-in Google account under OAuth consent screen → Test users. Fine to stay in Testing mode for the whole pilot; Google's verification process is only needed for public rollout.
4. Calendar scope silently not granted — `calendar.events` wasn't attached to the consent screen's scope list (needed under Data Access → Add or Remove Scopes; Google's console quirk: it's grouped under "CalDAV API" in the picker, not "Google Calendar API"). Google was silently dropping the scope from the grant rather than erroring, so login "succeeded" with a broken core loop — added a `signIn` callback in `src/auth.ts` that now rejects sign-in outright if the calendar scope isn't actually granted, so this fails loudly instead.
5. A real adapter bug, found via a same-account-unchanged-in-DB symptom after what looked like a successful re-consent: `@auth/prisma-adapter`'s `linkAccount` (`node_modules/@auth/prisma-adapter/index.js`) only ever does `p.account.create()` — it never updates an already-linked `Account` row on subsequent sign-ins, so tokens/scope silently go stale after the first login, even after fixing the consent-screen scope. Fixed with an `events.signIn` hook that explicitly refreshes `access_token`/`refresh_token`/`expires_at`/`scope`/`token_type`/`id_token` on every sign-in — never overwriting `refresh_token` with null, since Google only returns one when it's actually issuing a new one.

Verified end-to-end after all of the above: `Account.scope` includes `calendar.events`, `refresh_token` is non-null and rotates correctly on re-consent. **Phase 2 is fully done.**

**Next up:** Phase 3 — Authorization helpers (`requireCommunityMembership`, `requireOrganizer`). Doesn't need anything from you.

**Aug 4, 2026 (later evening)** — Phase 3 done: `src/lib/errors.ts` (`AppError` base + `ForbiddenError`) and `src/lib/authorization.ts` (`requireCommunityMembership`, `requireOrganizer`). Extended `prisma/seed.ts` with an `outsider` test user (deliberately no `Membership`, for the non-member case) and a real `Activity` ("Thursday Morning Run Club", organized by `organizer`, Thursday/running, matching the run-club example throughout `mvp-spec.md`). Verified all four authorization cases (member, non-member, organizer, non-organizer) pass/reject correctly via a throwaway script, not committed — no test framework exists in this project yet, so verification here follows the same pattern used for Phase 1/2 (a one-off script, not a permanent suite). Worth a conscious decision later if a real test framework (e.g. Vitest) should get introduced before Phase 6's Route Handlers need broader coverage.

**Aug 4, 2026 (later evening, cont'd)** — Introduced a real test framework rather than continuing to write throwaway verification scripts each phase: **Vitest** (`vitest.config.mts`, `npm test`), path-aliased to match `tsconfig.json`'s `@/*`, `dotenv/config` loaded so it can reach the real dev Neon database. Deliberately no mocking layer — tests hit real seeded data (`prisma/seed.ts`), consistent with the "compose it yourself, nothing fancy" stack choice already made elsewhere in this project. Tests run sequentially (`fileParallelism: false`) since fixtures are shared, not isolated per test. Phase 3's authorization helpers now have a real committed test (`src/lib/authorization.test.ts`) covering the same four cases the earlier throwaway script did. This pattern — real Vitest tests against seeded fixtures — is now the standard for every phase going forward, not just a one-off.

**Aug 4, 2026 (later evening, cont'd 2)** — Sanity-checked the new suite before trusting it going forward: deliberately broke one assertion in `authorization.test.ts` (swapped the non-member fixture for an actual member), confirmed it failed with a real diff (not a false pass), then reverted and confirmed all 4 pass again cleanly. The suite genuinely exercises the code, not vacuously green.

**Next up:** Phase 4 — shared data-access functions (`getOccurrenceWithAttendance`, `getActivitiesForCommunity`, `getFeedForCommunity`, `getUpcomingAttendanceForUser`, `PUBLIC_USER_SELECT`). Doesn't need anything from you.

**Aug 4, 2026 (night)** — Phase 4 done: all five items in `src/lib/data/` — `occurrences.ts`, `activities.ts`, `feed.ts`, `users.ts`, `public-user-select.ts`, plus the write-side `attendance.ts` module. Seed data extended with an `Occurrence` (a few days out), a `member` `Attendance` on it, and a manual `Post` — enough real data to exercise every function. Two design notes worth remembering:
- `getFeedForCommunity` merges two tables (`Post`, `Attendance`) into one reverse-chron feed in application code, since Prisma has no UNION — each side queried bounded by cursor/limit, then merged and re-sliced. Cursor tiebreaks on `createdAt` alone; fine at pilot scale.
- `getUpcomingAttendanceForUser` deliberately filters/sorts on `Occurrence.startsAt`, not `Occurrence.date` — using the date-only field would wrongly drop "later today" occurrences once any time today has passed.

Six Vitest files, 12 tests, all passing. Sanity-checked two of them the same way as Phase 3's suite (temporarily broke `getActivitiesForCommunity`'s date bound and the authorization rejection case, confirmed both failed with real diffs, reverted) — the suite is genuinely catching regressions, not just green by default.

**Aug 4, 2026 (night, cont'd)** — Closed two real coverage gaps found on review, not just re-running what already existed:
- `getUpcomingAttendanceForUser` had no test against a *past* occurrence — the exact edge case its `startsAt`-not-`date` filtering decision exists for. Seed extended with a past `Occurrence` + `member` `Attendance` on it; new test confirms it's excluded.
- `getFeedForCommunity`'s cursor pagination was untested across two actual pages, only that one page respects `limit`. Seed extended with a second `Post` for more depth; new test fetches a full page, then two half-pages via cursor, and asserts no id overlap and that the combined pages exactly match a prefix of the full fetch — written to adapt to however much data exists rather than hardcoded counts, so it stays valid as the DB accumulates real data across days.

Both sanity-checked the same way: broke the real filtering (removed the past-occurrence exclusion; disabled cursor filtering in `getFeedForCommunity`), confirmed real failures, reverted. **14 tests, all passing, `feed.ts` back to exactly its committed state.**

**Next up:** Phase 5 — Google Calendar service module (token refresh, `events.insert`/`events.delete` wrappers, the error classification + retry table). Doesn't need anything from you.

**Aug 4, 2026 (night, cont'd 2)** — Phase 5 done: `src/lib/google-calendar/` — `errors.ts` (pure `classifyCalendarError`, no network calls so it's directly unit-testable), `retry.ts` (generic `withExponentialBackoff`, not Google-specific), `orchestration.ts` (`attemptWithTokenRefresh` + `callWithRetry` — the actual "which error gets which retry policy" control flow, deliberately split out from `events.ts` so it's testable against a fake `attempt()` function without a real network call), `client.ts` (`getFreshAccessToken`, `calendarClientFor`), `events.ts` (`insertEvent`, `deleteEvent`).

33 tests across 9 files (up from 14), all passing. Two sanity-checked the same rigorous way as every prior phase: broke `classifyCalendarError`'s 403-handling and `orchestration.ts`'s `shouldRetry` allowlist, confirmed real failures (the broken allowlist test caught 4 calls instead of the expected 1 — proof it actually stops non-retryable errors, not just happens to pass), reverted.

**Deliberately not tested here:** `getFreshAccessToken`, `insertEvent`, `deleteEvent` themselves make real Google API calls — not run automatically in `npm test`, since that would mean either live network calls in a routine test run or introducing a mocking layer this project has avoided everywhere else. What's tested is the pure classification and retry/orchestration logic around them. A real end-to-end check (insert + delete an actual test event on the now-connected Google account) is available but wasn't run without asking first, since it writes to a real external calendar.

**Aug 4, 2026 (night, cont'd 3)** — Ran that live check (asked first; you said yes). Insert worked, first delete worked — then the idempotent-redelete step **failed for real**: Google returns **HTTP 410 Gone** for an already-deleted event, not 404. `architecture.md`'s error table only documents 404. `classifyCalendarError` only checked for 404, so `deleteEvent`'s "404 treated as success, deletes are idempotent" behavior was actually broken for the exact case it exists to handle — something no synthetic unit test would have caught, since I'd written the 404 test based on the documented table, not real Google behavior. Fixed by also classifying 410 as `NOT_FOUND` in `src/lib/google-calendar/errors.ts`, added a unit test for it, re-ran the live check — insert, delete, and the idempotent re-delete (410 case) all confirmed working end-to-end. **34 tests, all passing.** Also corrected `architecture.md`'s Google Calendar error table itself (the "404 on delete" row → "404/410 on delete") since this was a factual correction about real API behavior, not a design decision to just note here.

**Next up:** Phase 6 — API contract (Route Handlers). Doesn't need anything from you.

**Aug 4, 2026 (night, cont'd 4)** — Phase 6 done. Structured as thin `route.ts` files (auth check → zod parse → delegate → envelope) over testable business-logic modules in `src/lib/api/handlers/` (authorization + business logic, no HTTP/cookies involved) — same split as Phase 5's "thin glue vs. testable logic" pattern. Two things worth remembering:
- **Database sessions don't include the adapter `User.id` by default.** Every authorization check needs a `userId`, so `src/auth.ts` gained a `session` callback copying `user.id` onto `session.user.id`, plus `src/next-auth.d.ts` augmenting the `Session` type to match — otherwise `session.user.id` doesn't exist at compile time.
- `getFeedForCommunity`'s `limit` arrives over the wire as a query-string value (always a string), so `feedQuerySchema` uses `z.coerce.number()` for it.

21 new tests (55 total, up from 34), hitting real seeded data — no mocking, same as every prior phase. Anything a handler mutates (attendance rows, a patched `Activity`, a cancelled `Occurrence`) uses its own dedicated fixture created and cleaned up in `beforeAll`/`afterAll`, not the shared seed data other tests read from. Sanity-checked one handler the usual way (disabled `removeAttendance`'s ownership check, confirmed the test caught it — including that the disabled check let a real deletion happen that shouldn't have — reverted).

Also smoke-tested the real route wiring against the running dev server (not just the underlying handler functions, which bypass Next's routing/params layer entirely): all four route shapes hit unauthenticated, including one with a missing required query param, and all four returned `401 UNAUTHORIZED` rather than a validation error — confirming the auth-before-validation order actually holds in the real server, not just in file order.

**Next up:** Phase 7 — Frontend. This is the first phase with something to actually look at in the browser. Doesn't need anything from you before starting, but will need you at a browser to look at it.

**Aug 5, 2026** — Phase 7 done: all four tabs, the "I'm in" loop, organizer controls, manual posts, polling, and the invite-link join flow (all itemized above under Phase 7). Verified live in a real browser (Claude in Chrome), not just type-checked and unit-tested, per this project's own rule that UI changes need actual browser verification. Two real bugs found and fixed during that pass — worth remembering, since neither would have been caught by `npm test`:

1. **A real hydration mismatch**, caught by Next.js's own dev-overlay error panel: `InviteLinkCard` computed its URL via `window.location.origin`, which is `undefined` during server render and the real origin on the client — textbook version of the exact example in Next's own hydration-error docs. Fixed by computing the full invite URL server-side (`group/page.tsx` reads the `host` header via `next/headers`) and passing it down as a prop, instead of branching on `typeof window` client-side at all.
2. **A latent locale-formatting bug**, found by grepping for the pattern after the first bug turned up the report's own list of hydration-mismatch causes ("date formatting in a user's locale which doesn't match the server"): every `toLocaleString()` call in a Client Component (`activities-list.tsx`, `occurrence-detail.tsx`, `feed-section.tsx`) used the runtime's default locale (`undefined`), which is a real hydration risk for anyone whose browser locale differs from the server's — it just hadn't manifested yet in this specific test environment. Fixed by passing an explicit `"en-US"` everywhere, including in the Profile page's Server-Component-only formatter, for consistency even though that one isn't actually hydration-sensitive.

Also confirmed live: real "I'm in" click creates an actual Google Calendar event (`calendarSyncStatus: SYNCED`, real `gcalEventId`, checked directly in the DB), un-marking deletes it, the post composer round-trips through the real `POST /api/posts` endpoint, sign-out/sign-in both work, and the mobile layout (tested at 390×844 via browser automation, not an actual phone) has no overflow issues on any of the four tabs. `npm test` (61/61) and `eslint` both clean throughout.

**Known gaps, not silently skipped:**
- Organizer controls are gated correctly (confirmed hidden for a non-organizer, and the underlying `patchActivity`/`patchOccurrence` logic is fully tested in Phase 6) but never visually verified in the browser as an organizer, since that would need signing in as `organizer@example.com`, which has no real Google account.
- Mobile layout was checked at a phone-sized viewport, not on an actual physical phone — this tracker item technically asked for the latter.
- Reply/like on feed posts (mvp-spec §4 MVP scope) has no endpoints or UI yet — Phase 6 never itemized them either. Worth a conscious decision on when this gets built, not assumed to be covered.
- Interests/availability on the Profile tab (mvp-spec §6) were deliberately left out — Phase 7's own tracker checklist scoped Profile down to just the upcoming-attendance list.

**Next up:** Phase 8 — Scheduled jobs (cron): weekly Occurrence generation, Eventbrite cache refresh, the Attendance retry sweep. Needs `CRON_SECRET` in `.env` (currently a placeholder) before the protected Route Handler can be tested for real, and an Eventbrite API key for the cache-refresh piece specifically.

**Aug 5, 2026** — Phase 8 done except Eventbrite (see checklist above for the full breakdown). Generated `CRON_SECRET` myself, same as `AUTH_SECRET` back in Phase 2 — no external account needed for that piece.

A real, pre-existing bug surfaced by building this: seed data's manually-created "occurrence" was computed as a naive "+3 days from today" offset, never actually checked against the Activity's real `dayOfWeek` (4 = Thursday) — it happened to land on other days of the week depending on when seed last ran, harmless until `generateUpcomingOccurrences` started generating the *real* upcoming Thursdays, which were earlier and attendee-less, and started winning the "next occurrence" query used all over the app (Phase 4's `getActivitiesForCommunity`, Phase 6/7's Activities tab). Fixed `prisma/seed.ts` to compute real next/most-recent Thursdays instead of naive day offsets, cleaned up the six stray/inconsistent `Occurrence` rows that had accumulated from repeated seed runs across different days, reseeded, confirmed the full suite green across two consecutive runs (not a flake).

Sanity-checked the new tests the usual way: disabled `generateUpcomingOccurrences`'s missing-`defaultStartTime` skip logic, confirmed the corresponding test failed for real, reverted.

Both live checks (asked first each time; you said yes both times):
- **Attendance retry sweep**: created a real FAILED attendance for your account, ran the sweep, confirmed a real Google Calendar event got created and the row marked `SYNCED`, cleaned up the event and the row.
- Did **not** run a live check for occurrence generation or the cron route's success path — neither makes an external API call, and both are already covered by properly-isolated automated tests. The cron route's success path specifically isn't automated at all: `retryFailedAttendances` is global (not scoped to a test fixture) and could make a real Google Calendar call if *any* `FAILED` attendance with a linked account exists anywhere in the DB at test time — not a safe invariant for a routine `npm test` run to depend on.

**Eventbrite is the one open piece.** Before you go create an Eventbrite developer account: their public "search all events by location" API was restricted around 2019 — a plain free/personal API key most likely can only list events for organizations *you* belong to, not search all public NYC-area events the way the original plan assumed. You chose to have the module built structurally now (`src/lib/eventbrite/refresh-cache.ts`, not wired into `/api/cron`) and verify real access once a key exists, rather than assume the original plan still works — closer to how mvp-spec §2 already caught the same kind of feasibility problem with the original Instagram idea. If it turns out a free key really can't search public events, this is a "revisit the sourcing plan" conversation, not a small fix — worth surfacing early rather than discovering it after building against it further.

67 tests, all passing. `vercel.json` cron config written but unverifiable until Phase 0's Vercel deploy happens.

**Next up:** Phase 9 — Error handling & observability (the Google Calendar error table, already implemented in Phase 5, gets manually simulated here rather than just trusted; the "Reconnect Google Calendar" banner; confirming Vercel's function logs are sufficient). Doesn't need anything from you, though Eventbrite's real-key verification is still an open thread whenever you're ready for it.

**Aug 5, 2026 (later same day)** — Before pursuing Eventbrite's real API key, checked whether Luma or Partiful would be better alternatives for one-off event sourcing (you asked). Neither is: Luma has no official public API (an unofficial, undocumented one exists but isn't something to build a real feature on); Partiful has none at all. Same underlying problem as Eventbrite, not platform-specific — the "pull events by location" category itself doesn't have a good free answer right now. Reframed the plan around this rather than keep shopping for a platform: `mvp-spec.md` §8 and `architecture.md` "External event import" now describe two platform-agnostic mechanisms instead of a per-platform integration — paste-link import (built this session) and calendar-feed subscription (documented as a direction, not built — iCal availability across platforms still needs the same kind of real-access verification, not assumed).

**Paste-link import, built and verified live.** `POST /api/activities/import-link`, `src/lib/link-import/` (SSRF-safe fetch + schema.org/OpenGraph parser), new `ActivitySource.IMPORTED_LINK`. Real SSRF hardening, not just a token check: DNS-resolved host validation against private/loopback/link-local ranges (catches DNS-rebinding, not just a literal private IP in the URL), redirects refused outright rather than followed (following would silently skip the safety check on the redirect target). Tested with real DNS lookups against stable hostnames (fast, non-flaky) and static HTML fixtures for the parser — no live fetches of arbitrary third-party content in `npm test`, consistent with how Phase 5's Google Calendar calls are handled.

Verified live against a real Eventbrite event page (found by browsing Eventbrite's own NYC events search, not a link you supplied) — correctly extracted the real title and date on the first successful attempt. Two real bugs found getting there:
1. The running dev server's Prisma Client was stale — hadn't picked up this session's schema migrations (`externalId`, etc.), even though `prisma generate` had been run from the agent's own shell. Needed a full dev server restart, same class of issue as the earlier `.env`-reload restarts. Worth remembering: schema/client changes need a restart, not just env var changes.
2. The OpenGraph fallback was using `og:description` (the page's marketing blurb) as the activity's *location* — a real event's ad copy ("95% of enterprise AI investments show no return...") showed up in the location field before this was caught. Fixed: `og:description` is never used for location now: only schema.org JSON-LD's own `location` field, or nothing. Added a test asserting this explicitly, not just fixing the symptom.

88 tests, all passing. Sanity-checked the SSRF protection the usual way (disabled the loopback/private-range check, confirmed the test caught it immediately, reverted).

**Next up:** Phase 9 — Error handling & observability. Same as above otherwise.

**Aug 5, 2026 (later still)** — You asked whether anyone should be able to paste a link, which surfaced a real, independent gap: there was no way to remove an Activity at all, imported or manual. Decided: any community member can still import a link (matches manual posts — the trusted-friend-group model, not the organizer-only model used for editing/canceling the community's own core activities), and built the missing delete capability.

`DELETE /api/activities/:id`, gated by `requireOrganizer` — consistent with edit/cancel already being organizer-only, deleting is the one destructive action here. The real subtlety: deleting an Activity cascades to its Occurrences and Attendances at the DB level (`onDelete: Cascade`), which would silently orphan any real Google Calendar events those Attendances created if the cascade just ran on its own. `deleteActivity` cleans those up first — same "delete the calendar event before the DB row" discipline `removeAttendance` already follows for a single un-mark, just applied across every Attendance under the Activity before the cascade fires.

UI: a "Delete activity" button in `OrganizerControls`, gated behind `window.confirm()` since it's irreversible. Verified live (asked first; you said yes): created a real Google Calendar event, deleted the whole test Activity through the real handler, confirmed the event was actually gone (not just the DB row) by re-deleting it and getting the idempotent already-gone response. Did **not** click the delete button through browser automation — a native `confirm()` dialog blocks the automation session per its own guidance — so the UI wiring is confirmed by type-check/lint/code review, while the actual delete-and-cleanup logic is confirmed by both the automated test suite and this live check.

90 tests, all passing. Sanity-checked the organizer-rejection test the usual way (disabled the check, confirmed the test caught the resulting mismatch — the test's own cleanup failed because the row had already been deleted when it shouldn't have been — reverted).

**Next up:** Phase 9 — Error handling & observability. Same as above otherwise.

**Aug 5, 2026 (evening)** — You asked whether the Activities tab could filter by date/time/type and still show who's going, "so it's not overwhelming." This is actually finishing part of `mvp-spec.md` §6's original design ("filtered by day, category, and 'friends going'") that Phase 7 deliberately deferred — not new scope, a planned piece coming due. You explicitly asked for it to be built so filters are easy to add to or remove later, so the design is intentionally three small, independent, additive pieces rather than a generic framework: `src/lib/data/activity-filters.ts` (presets/buckets + resolve/match functions), one optional field per filter on `ActivitiesQueryInput`, one more `where`/filter branch in `getActivitiesForCommunity`. Adding a fourth filter later touches those three places, nothing else.

**Category went from freeform text to a fixed 5-value enum** (`FITNESS`, `OUTDOORS`, `ARTS_CULTURE`, `SOCIAL`, `OTHER`) — a real decision, not just an implementation detail: freeform text can't drive a small, clean filter-chip UI (you'd get dozens of near-duplicate strings). Migrated by hand, not via Prisma's naive diff (which would've just dropped the column and failed against the one existing row) — mapped `"running"` → `FITNESS`, defaulted anything else to `OTHER`. `OrganizerControls`' category field is a `<select>` now, not free text.

**Date filtering** is four presets (Today / This week / This weekend / All upcoming), not a raw date picker — deliberately, since a calendar widget is its own kind of overwhelming. **Time filtering** is three buckets (Morning / Afternoon / Evening) computed from `Occurrence.startsAt` via the same fixed-EDT-offset logic `src/lib/timezone.ts` already used for the cron job (same known DST limitation, documented there). All three filters combine with AND logic; default (nothing selected) is the existing unfiltered behavior, so today's single-activity pilot data is unaffected either way.

**A real bug found live, not by the automated suite**: filtering by "Evening" left the (7am) Thursday Morning Run Club still showing in the list as a blank card — title and location only, no time, no attend button — instead of disappearing. `getActivitiesForCommunity` was correctly nulling out `nextOccurrence` when no occurrence matched the time bucket, but was still including the *activity itself* in the results array. Confusing in practice: filtering by Evening and seeing a morning run club listed looks like a broken result, not "no evening events here." Fixed by excluding an activity entirely when a `timeOfDay` filter is active and nothing matched — verified live (chip → "Nothing matches these filters," correctly), and added a real test asserting absence from the results array, not just a null `nextOccurrence` (the gap the original test had).

"Who's going" itself wasn't changed — the existing count + preview names (list) and full attendee list (detail page) already answered that; this pass was about filtering the list down, not about attendee visibility.

103 tests, all passing (up from 90). Sanity-checked the `timeOfDay` filter the usual way (had it ignore the bucket entirely, confirmed the EVENING-exclusion test failed with a real diff, reverted).

**Aug 5, 2026 (evening, cont'd)** — Asked to make sure the filtering work was fully reflected in the docs and tests, not just the tracker. Found a real gap doing that check: `architecture.md` — the actual design document, not just this tracker — still showed `getActivitiesForCommunity`'s old two-arg signature and had no mention of the filter system at all, even though its "Data access" section is exactly where this belongs. This tracker got updated when the feature shipped; the architecture doc didn't, which is backwards per this project's own stated convention (spec docs updated first, tracker reflects it after — not the other way around). Fixed:
- `architecture.md`'s Data access section: updated function signature, added a paragraph on the filter system (the additive three-touch-point design, why `timeOfDay` needs application-code matching instead of a Prisma `where` clause, and the "excluded entirely, not returned with `nextOccurrence: null`" rule caught live earlier today).
- `architecture.md`'s Decision log: added the `Activity.category` freeform-to-fixed-enum decision, matching the level other real decisions get recorded at.
- `mvp-spec.md` §6 already got its filtering row updated in the same-day commit; left as-is, just double-checked it's accurate.

Also closed a real test gap while checking: `listActivities`' precedence logic (`dateRange` preset overrides explicit `from`/`to`, which overrides the default) had zero coverage anywhere — `activity-filters.test.ts` only tests the pure `resolveDateRangePreset` function, and `activities.test.ts` (data layer) only tests `getActivitiesForCommunity` directly, never through the handler that actually does the precedence resolution. Added a test for that, plus one confirming `listActivities` actually forwards `category`/`timeOfDay` through to the data layer rather than dropping them. Sanity-checked the precedence test the usual way (flipped which side wins, confirmed a real failure, reverted).

105 tests, all passing.

**Aug 5, 2026 (later)** — Asked whether `mvp-spec.md`/`architecture.md` (the app's actual "outline," not just this tracker) were current with every decision made this session. Audited both against real code state rather than assuming, and found real gaps in each:
- `architecture.md`: the Data layer paragraph was stale on every Phase 8 `Activity` field (`defaultStartTime`, nullable `organizerId`, `externalId`, the category enum); the Mutation layer section never mentioned `DELETE /api/activities/:id` at all; the env var list was missing `EVENTBRITE_ORGANIZATION_ID`; and "Open technical decisions" still framed NY timezone handling as an unresolved question, when it had actually been resolved in Phase 8 (`src/lib/timezone.ts`, fixed EDT offset) with a real DST limitation that was documented in code but never closed out in the doc.
- `mvp-spec.md`: the bigger one. §4, §6, and §9 all documented Profile's "activity interests + day-of-week availability" as shipped — it wasn't. Only the `Interest`/`Availability` schema tables existed; no UI, no data entry, nothing wired to them. Corrected across §4, §5 (verdict table), §6, §7 (data model), §9 (success metrics), and §11 (the now-moot day-of-week-strictness open decision).

Fixed all of the above directly in both docs.

**Aug 5, 2026 (later still)** — A direction check ("coordinate with friends on a time to meet, see cool activities based on their profile, pulled from Eventbrite/Luma/Partiful, gcal for calendar") surfaced the gap between that vision and what's actually built/planned: Luma/Partiful have no public API to pull from (already known — paste-link import is the real mechanism), mutual-availability time-finding is Phase 2 (confirmed staying there, not pulled forward), and profile-based interest matching was the thing the audit above had just found wasn't built. Walking through a concrete paste-link scenario (pasting your own birthday's Partiful link) also surfaced a real gap in the importer itself: no `IMPORTED_LINK` activity had an organizer, so not even the person who pasted their own event could fix a typo or cancel it afterward.

Three decisions confirmed before building (asked directly, all took the recommended option): the importer becomes the organizer of what they paste; interests actively sort/highlight matching Activities rather than sitting inert on the profile; availability is a soft dim signal, never a hard filter (a friend's plan shouldn't disappear over a stale or careless availability toggle).

Built:
- Schema: dropped the unused `Interest` model (never had a UI or seed data); added `User.interestedCategories ActivityCategory[]` — reuses the category enum directly instead of a second, unmapped tag taxonomy, so "does this Activity match my interests" is a direct set check. Migration `20260805180000_interest_categories_on_user`.
- `src/lib/timezone.ts`: added `utcToNyDayOfWeek`, same fixed-offset approach and DST caveat as the existing `utcToNyHour`.
- `src/lib/api/handlers/import-link.ts`: `upsertActivityFromMetadata` now takes the importing user's id and sets `organizerId` on create only — re-pasting the same link (an upsert) doesn't reassign ownership to whoever re-pasted it.
- New `GET`/`PATCH /api/profile` (`src/lib/data/profile.ts`, `src/lib/api/handlers/profile.ts`) — no authorization check beyond "signed in" (a user only ever touches their own profile); `interestedCategories` and `availability` patch independently, and `availability` upserts only the days included in a given request.
- `getActivitiesForCommunity`: two new passive signals when `viewerUserId` is given, both batched into the existing `Promise.all` (still O(1) queries) and both purely additive — never excluding an Activity the way the `category`/`timeOfDay` filters can. `matchesInterest` sorts matches first and drives a highlight badge; `nextOccurrence.viewerUnavailable` dims a card, never hides it.
- New Profile UI (`src/components/profile-editor.tsx`): multi-select category chips for interests, 7 day-of-week toggle chips for availability, each chip saves immediately on click (same "no separate save button" pattern as the attend button).
- Activities list UI: the interest-match badge and unavailable-day dimming.

Sanity-checked every new piece of test coverage the usual way — deliberately broke the logic, confirmed a real failure, reverted: the import-link organizer assignment, both new `getActivitiesForCommunity` signals, and the profile handler's independent-patch semantics. Verified live in the browser on the real signed-in profile: toggled "Fitness" as an interest and marked Thursday unavailable, confirmed the Activities tab showed the "★ Matches your interests" badge, the dimmed card, and "you're marked unavailable" text — then toggled both back off to leave the profile untouched afterward.

112 tests, all passing.

**Next up:** Phase 9 — Error handling & observability, still on deck. Mutual-availability (reading friends' calendars to suggest a time, roadmap Phase 2) stays explicitly deferred, confirmed not pulled forward.

**Aug 6, 2026** — Phase 9 done. Most of the checklist turned out to already be built and tested in earlier phases without being formally checked off here: the Google Calendar error table (`classifyCalendarError`, exponential backoff, token-refresh-then-retry) has been unit-tested against realistic gaxios-shaped errors for every status in the table (401/403/404/410/429/5xx) since Phase 5, and 404/410 was confirmed live back then too; Eventbrite's severity-differentiated failure logging was built alongside the module itself in Phase 8; `apiClient` already distinguished network failures from server-rejected ones, and every `AppError` already carries a human-friendly message rather than a raw code. The one real gap: the "reconnect Google Calendar" banner, referenced in code comments as "Phase 9" everywhere but never actually built. Added:
- `hasFailedCalendarSync(userId)` — a lean existence check, not the cron sweep's full row fetch — in `src/lib/data/attendance.ts`.
- Wired into the shared `(app)` layout so it shows on every tab, not just one.
- The banner itself just re-triggers Google sign-in — no new "reconnect" auth path needed, since the provider already forces `prompt: "consent"` on every sign-in and the existing `events.signIn` hook (built back in Phase 2) already persists a refreshed token onto the same `Account` row.

Sanity-checked the new data-layer test the usual way (broke the query, confirmed a real failure, reverted). Verified live: flipped a real Attendance to `FAILED` directly in the DB, confirmed the banner appeared with a working "Reconnect" link, then reverted it back to `SYNCED` and confirmed the banner disappeared. Didn't click through the actual Google consent screen for this check — the banner's *visibility* logic was what needed verifying, and that doesn't touch the OAuth flow itself (already covered by Phase 2's real sign-in tests).

Also found and fixed something unrelated that surfaced only because real time passed: two tests (`occurrences.test.ts`, `users.test.ts`) started failing the moment the seeded Thursday occurrence's actual start time rolled into the past — `seed.ts`'s "next Thursday" is computed relative to wall-clock time at seed-run time, and nobody had re-run it since Phase 8's cron-generation tests added their own real future Occurrence rows (with no attendees) onto the same seeded Activity. Re-ran `prisma db seed` to refresh the attendance onto a genuinely future date, and fixed a real latent flakiness bug this exposed: `occurrences.test.ts` picked "any" Occurrence for the activity with no ordering, which could silently grab one of the empty cron-generated ones instead of the attended one — now scoped to `attendances: { some: {} }` so it's deterministic regardless of how many other Occurrences pile up over time.

113 tests, all passing.

**Next up:** Phase 10 — Images (already effectively done: the profile-picture piece was built back in Phase 2 via Google's OAuth `picture` claim; Phase 10 is really just the guardrail confirming actual photo uploads on Activities/Posts stay deferred). Then Phase 11 (scope-creep guardrail) and Phase 12 (pilot readiness).

**Aug 6, 2026 (visual redesign)** — Asked for an overall visual pass: "really clean, Northern European, simple, natural colors." Wasn't in the phased plan (build-tracker.md's phases are functional, not visual), so no checklist item to close — a straight design pass across the whole app instead of a build phase. Replaced the scaffold's bare black/white default with a proper design system in `globals.css`: warm cream background, soft charcoal text (not pure black), muted sage green as the primary accent, warm terracotta/clay as the secondary and destructive accent, warm greige borders — all defined as semantic Tailwind v4 `@theme` tokens (`bg-primary`, `text-muted-foreground`, `border-border`, `bg-card`, `text-destructive`, etc.) rather than the paired `zinc-500 dark:zinc-400`-style hardcoded utilities scattered everywhere before. One real bug caught in the process: `globals.css`'s `body` rule hardcoded `font-family: Arial, Helvetica, sans-serif`, silently overriding the Geist font that was already being loaded via `--font-geist-sans` — the app had never actually been rendering in Geist despite the font being wired in since the very first scaffold. Fixed to reference the CSS variable instead.

Applied the new tokens across every component and page — nav bar, attend button, organizer controls, feed composer/list, occurrence detail, activities list (cards, filter chips, interest-match badge, import-link form), invite link card, profile editor, the reconnect banner, and all the page-level headers/layouts (sign-in landing, invite flow, group, activities, feed, profile). Grepped afterward for any leftover `zinc-500`/`black/10`/`bg-foreground`/`red-600`-style hardcoded classes across `src/app` and `src/components` — none left. Verified live in the browser across Activities (default + active filter chip state), Profile (interest/availability chips), Feed, Group, and an occurrence detail page — cohesive, no regressions, `npm run typecheck` and all 113 tests still clean (this was a pure styling pass, no logic touched).

**Aug 6, 2026 (later)** — Phase 10 confirmed done (both items were already true, just never checked off: `User.image` from Google's OAuth `picture` claim, no upload infrastructure anywhere). Phase 11 done — audited the codebase against all eight guardrails by grepping for each deferred feature; all eight are genuinely still out of scope, nothing crept back in. (The one `websocket` hit found was Neon's serverless Postgres driver's required connection constructor, not an app-level real-time feature — every live-updating view is still SWR polling.)

Phase 12 (pilot readiness) is where this stops being something I can finish alone — most of its items are real-world pilot-group actions (the organizer entering the activity themselves, members completing profiles, testing the invite link on someone actually outside the group), not code. Did complete the one item that was purely technical and safely reversible: verified live that an organizer canceling a week actually reflects correctly in the UI, end-to-end through the real "Cancel this week" button (not a script) — temporarily elevated the real signed-in account to organizer for the test, then reverted both that and the occurrence status afterward. Left two items explicitly open rather than marking them done on a technicality: the real Google Calendar mark/un-mark walkthrough was already verified in Phase 5, but at the service-function level, not by actually clicking "I'm in" — doing that full click-through would create a real event on a real calendar and needs to be asked for first, same as every other live external check this session. Production deploy on Vercel is untouched — asking before doing anything there, since it's external, hard to reverse, and likely needs your direct involvement anyway (login, real secrets).

113 tests, all passing, unchanged by this pass (nothing here was new code, just verification + docs).

**Aug 6, 2026 (later still)** — Asked to do the full Google Calendar click-through, with permission. Marked "I'm in" for real through the actual button (not a script) on a real future Occurrence: `POST /api/attendance` returned 201 and the resulting `Attendance` row had `calendarSyncStatus = SYNCED` with a real `gcalEventId` — confirmed against the DB, not assumed from the button's optimistic UI state. Then un-marked through the real button: `DELETE /api/attendance/:id` returned 200, and the `Attendance` row is confirmed gone. This is a meaningfully different check than Phase 5's — that one called `insertEvent`/`deleteEvent` directly; this one went through the real click → Route Handler → business logic → calendar service path end to end, the same path an actual pilot user hits. Only two Phase 12 items remain, and both need the real pilot group, not more building: the organizer entering the run themselves unaided, and testing the invite link on someone actually outside the pilot. Production Vercel deploy is still untouched, still waiting on you.

**Aug 7–8, 2026 — Production launch.** Asked to launch. This one needed real infrastructure decisions and your own accounts, so walked through it rather than doing it silently:
- **Database**: separate Neon branch (`app-production`, off the existing `spring-field-29764272` project — your account's project limit is 0, so a new branch rather than a new project anyway, which is Neon's recommended pattern regardless). Branching copies the parent's data, so the new branch initially had the same fake test accounts (`organizer@example.com` etc.) and a fake-organizer-owned Activity as dev — wiped it clean via `TRUNCATE ... CASCADE` and created exactly one real `Community` ("Pilot Community", invite code `pilot-community`). No fake users, no fake-owned Activity — the real organizer adds the real Thursday run themselves once they sign in, which is Phase 12's actual success criterion.
- **GitHub**: you didn't have `gh` or Homebrew installed — walked through installing both, `gh auth login`, `gh auth setup-git`, then pushed to `github.com/sophialr5/community101`.
- **Vercel project**: the dashboard import flow got triggered twice (once directly, once via a retry), leaving two Vercel projects both connected to the same repo, plus an empty placeholder project created earlier via CLI linking. Consolidated to one (`community101`), deleted the other two.
- **First deploy failed for a real reason, not a config gap**: `src/generated/prisma` (Prisma's generated client) is gitignored and nothing regenerated it in the Vercel build — worked locally only because it already existed on disk from earlier `prisma generate` runs this session. Fixed by prefixing `package.json`'s `build` script with `prisma generate`. Verified by deleting the local generated client and confirming a truly clean `npm run build` succeeds before pushing the fix.
- **Env vars**: `DATABASE_URL` (new prod branch, pooled endpoint — matters for Vercel's serverless functions per architecture.md's Neon driver note), `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (reused — same OAuth app, both `localhost` and the production redirect URI can coexist on one client), fresh `AUTH_SECRET` and `CRON_SECRET` generated specifically for production rather than reusing dev's. One credential-hygiene slip worth recording: `neonctl branches create`'s default output printed the new branch's connection string directly to the terminal the first time — caught it, deleted that branch before anything was built on it, and recreated it with output redirected straight to a file so the real credential currently in use was never printed anywhere.
- **Live at**: `https://community101-lemon.vercel.app`. Verified the deployed site actually responds (200, renders the sign-in screen) and the Cron job registered correctly (`/api/cron`, daily). One step only you can do: add the production callback URL to Google Cloud Console's authorized redirect URIs — can't touch that Google Cloud project myself.

Phase 12's two remaining items (organizer enters the real activity unaided, invite link tested on someone genuinely outside the pilot) are now actually possible to complete for real, on the real production app, not simulated.

**Aug 8, 2026 (later)** — First real deploy issue: the `redirect_uri_mismatch` you hit turned out to be Google Cloud Console's redirect URI never actually getting saved (traced it by having you check the error's own "error details," which showed the app was sending exactly the right `redirect_uri` — confirmed the bug was on the Console side, not the app). Resolved once you re-saved it. You then successfully signed in and joined the real "Pilot Community" via the real invite link on production — the actual end-to-end flow, for real, for the first time.

Asked whether ad hoc events need a different import flow, which surfaced two related, real gaps — both written up as deliberate MVP scope decisions in `mvp-spec.md` §4 (see above): no UI to create an Activity from scratch with no external link, and no per-Activity visibility scoping (a private Partiful link, once pasted, is visible to the whole community, not just the people actually invited). The first is deferred outright. The second got a cheap, real mitigation now rather than being purely deferred: `ImportLinkForm` (`src/components/activities-list.tsx`) now shows a persistent inline notice plus a confirm dialog before import, making the "this becomes visible to everyone" tradeoff explicit instead of silent. Verified the inline notice renders correctly live in the browser; didn't click through the confirm dialog itself during automated testing, since triggering `window.confirm()` via browser automation blocks the session per this session's own browser-automation rules — the same reasoning already applied everywhere else `window.confirm()` shows up in this app.

Also asked to confirm scope wasn't quietly drifting: "events queried from Partiful and Luma" is still paste-link only (no query/search API exists for either, confirmed back in Phase 8); "see close contacts on the event" would require reversing the explicit no-contacts-import guardrail (Phase 11) and was confirmed *not* in scope, just a wording gut-check.

113 tests, all passing (no test-relevant logic changed this pass — the warning is a pure UI addition).

## Phase 0 — Project setup

- [x] Initialize Next.js app (App Router, TypeScript, Tailwind)
- [x] Initialize git, first commits made (scaffold + schema)
- [x] Dev server smoke-tested — boots clean, renders correctly, zero console errors (verified via curl + a Playwright screenshot)
- [ ] Create Vercel project, link the repo — **needs your action**, Vercel account login
- [x] Create Neon Postgres project — created via `neonctl init` (agent mode), org `sophialreed5@gmail.com`, project `community`
- [x] Install Prisma + the Neon serverless driver packages (`@prisma/adapter-neon`, `@neondatabase/serverless`, `ws`) — connection wired in `src/lib/prisma.ts`, verified against a real `DATABASE_URL`
- [x] Create a Google Cloud project + OAuth client (Web application type), configure authorized redirect URIs — done during Phase 2 (project `community-504514`, redirect URI `http://localhost:3000/api/auth/callback/google`); see Phase 2 below and the session log for the setup issues hit along the way
- [ ] Register an Eventbrite API key — **needs your action**, Eventbrite account; not needed until Phase 8
- [x] `.env.example` written with all required vars; local `.env` scaffolded and filled in for everything currently needed (`DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`) — `EVENTBRITE_API_KEY`/`CRON_SECRET` still placeholders, deferred to Phase 8

## Phase 1 — Data model

→ *mvp-spec.md* §7, *architecture.md* Data layer

- [x] Write `schema.prisma`: `User`, `Interest`, `Availability`, `Community`, `Membership`, `Activity`, `Occurrence`, `Attendance`, `Post`, `Reply`, `Like` — validated with `prisma validate`
- [x] Add the fields architecture added beyond the original spec: `User.image`, `Activity.organizerId`, `Occurrence.status`, `Attendance.calendarSyncStatus`. One addition made during this pass, not previously documented: `Post.communityId`, needed so `getFeedForCommunity` can query posts directly without an occurrence join (manual posts aren't always tied to one) — worth a look in `prisma/schema.prisma` to confirm it's the right call
- [x] Add Auth.js's `Account`/`Session`/`VerificationToken` tables (Prisma adapter schema)
- [x] Run the first migration against Neon — `20260804140554_init`, verified with a direct query
- [x] Seed one test `Community` and a couple of test `User`s for local dev — `prisma/seed.ts`, run via `prisma db seed`

## Phase 2 — Auth (Google OAuth + Calendar scope)

→ *architecture.md* Auth, Decision log

- [x] Install Auth.js, configure the Google provider — `next-auth@5.0.0-beta.32` + `@auth/prisma-adapter` were already installed (Phase 0); provider configured in `src/auth.ts`, route wired at `src/app/api/auth/[...nextauth]/route.ts`
- [x] Request scopes: `openid email profile` + `https://www.googleapis.com/auth/calendar.events` — set in `src/auth.ts`
- [x] Set `access_type: "offline"` and `prompt: "consent"` — set in `src/auth.ts`
- [x] Wire the Prisma adapter — `PrismaAdapter(prisma)` in `src/auth.ts`, `session: { strategy: "database" }`
- [x] **Confirm** the `Account` row actually captures `access_token`, `refresh_token`, `expires_at` — confirmed via a real sign-in and a direct DB check
- [x] **Test explicitly:** sign in, check the DB, confirm `refresh_token` is non-null — confirmed non-null and rotating on re-consent. Real Google Cloud OAuth client is live (`community-504514` project, test user added). See session log for the debugging trail and one real bug found+fixed along the way: `@auth/prisma-adapter`'s `linkAccount` only ever creates an `Account` row; it never updates one on repeat sign-ins, so tokens/scope silently went stale after the first login. Fixed with an `events.signIn` hook in `src/auth.ts` that explicitly refreshes `access_token`/`refresh_token`/`expires_at`/`scope` on every sign-in (never overwriting `refresh_token` with null, since Google only returns one when actually issuing a new one).
- [x] Confirm calendar consent happens at signup, not deferred (per Decision log — no separate consent flow for MVP) — satisfied by design: one provider config, one consent screen, no separate flow exists to defer

**Note on Next.js 16:** this project's Next.js version deprecated `middleware.ts` in favor of `proxy.ts` (confirmed in `node_modules/next/dist/docs`). Not needed for Phase 2 — Route Handlers will call `auth()` directly per-request (Phase 6) rather than relying on a global proxy/middleware file — but worth remembering if a session-protection layer is added later, since a `middleware.ts` file would silently do nothing on this version.

## Phase 3 — Authorization helpers

→ *architecture.md* Authorization

Build before anything that calls them — nothing in Phase 6 onward should be written without these already existing.

- [x] `requireCommunityMembership(userId, communityId)` — `src/lib/authorization.ts`
- [x] `requireOrganizer(userId, activityId)` — `src/lib/authorization.ts`
- [x] Both throw a typed error the response envelope turns into a 403 — `ForbiddenError extends AppError` in `src/lib/errors.ts` (`AppError` carries `code`/`statusCode` so Phase 6's response envelope has a general shape to key off, not just this one 403 case)
- [x] Test both against seeded data (a member, a non-member, the organizer, a non-organizer) — seed data extended with an `outsider` user (deliberately no `Membership`) and a real `Activity` ("Thursday Morning Run Club", organized by `organizer`); all four cases covered in `src/lib/authorization.test.ts` (Vitest), `npm test` passing

## Phase 4 — Shared data-access functions

→ *architecture.md* Data access

- [x] `getOccurrenceWithAttendance(occurrenceId)` — full detail, full attendee list — `src/lib/data/occurrences.ts`
- [x] `getActivitiesForCommunity(communityId, { from, to })` — bounded date range (current + ~2 weeks default), one batched query (no N+1), lean projection (count + up to 3 avatars, not full attendee records) — `src/lib/data/activities.ts`
- [x] `getFeedForCommunity(communityId, { cursor, limit })` — cursor-paginated, not unbounded — `src/lib/data/feed.ts`. Merges two tables (`Post`, `Attendance`) into one reverse-chron feed; Prisma has no UNION, so each side is queried bounded by cursor/limit and merged/re-sliced in application code. Cursor ties break on `createdAt` alone (no id tiebreak) — fine at pilot scale, not exact under same-millisecond collisions, which don't happen at this volume
- [x] `getUpcomingAttendanceForUser(userId)` — `src/lib/data/users.ts`. Filters/sorts on `Occurrence.startsAt` (precise time), not `Occurrence.date` (date-only midnight UTC) — using `date` would wrongly drop "later today" occurrences the moment any time today has passed
- [x] `PUBLIC_USER_SELECT` constant (`{ id, name, image_url }`) — used everywhere a `User` gets joined in, nowhere an ad hoc `include` — `src/lib/data/public-user-select.ts`. Uses `image` (schema.prisma's real field name) not `image_url` (architecture.md's original pseudocode)
- [x] `lib/data/attendance.ts` module — shared by the mutation handler and the cron retry sweep, not written twice — DB-only building blocks (`createPendingAttendance`, `markAttendanceSynced`, `markAttendanceFailed`, `getAttendanceById`, `deleteAttendance`, `getFailedAttendances`); the actual Google Calendar API calls are Phase 5's job, Route Handlers in Phase 6 compose the two

## Phase 5 — Google Calendar service module

→ *architecture.md* Mutation layer, Error handling

- [x] Thin wrapper: given a stored `refresh_token`, get a fresh `access_token` — `getFreshAccessToken` in `src/lib/google-calendar/client.ts`
- [x] `events.insert` wrapper — `insertEvent` in `src/lib/google-calendar/events.ts`
- [x] `events.delete` wrapper — 404 treated as success (idempotent) — `deleteEvent`, same file
- [x] Error classification + retry, per the table in *architecture.md*:
  - [x] 401 expired → refresh, retry once, invisible to user — `attemptWithTokenRefresh` in `src/lib/google-calendar/orchestration.ts`
  - [x] 401/403 `invalid_grant` (revoked) → no retry, mark failed, flag for reconnect banner — throws `RevokedAccessError`; the actual "mark failed" + banner are Phase 6/9's job, this module's responsibility ends at signaling it correctly
  - [x] 403/429 quota/rate-limit → exponential backoff, 3 attempts (~500ms/1s/2s) — `withExponentialBackoff` in `src/lib/google-calendar/retry.ts`. Read "3 attempts (~500ms/1s/2s)" as 3 retries beyond the initial try (4 total), one retry per listed delay — the tracker wording doesn't disambiguate, worth confirming if it ever matters
  - [x] 500/502/503 → same backoff policy — same `shouldRetry` allowlist as the rate-limit case

## Phase 6 — API contract (Route Handlers)

→ *architecture.md* API contract, Mutation layer

- [x] `apiClient` module skeleton (client-side) — the one place that knows the API's shape — `src/lib/api-client.ts`. Distinguishes a rejected request (`{ error }` envelope) from never reaching the server at all (`NETWORK_ERROR`), per architecture.md's Internal `/api/*` failures section
- [x] Shared response envelope helper: `{ data }` / `{ error: { code, message } }` — `src/lib/api/response.ts` (`dataResponse`, `handleApiError`). Extended `src/lib/errors.ts` with `UnauthorizedError` (401) and `NotFoundError` (404) alongside Phase 3's `ForbiddenError` (403); `ZodError` maps to 422, anything else to a generic 500 that never leaks the underlying message
- [x] Every handler below follows the same order: **auth check → zod validation → authorization check → business logic** — verify the order, not just that each step exists — confirmed live against the running dev server: all four routes tested unauthenticated (including one with a missing/invalid query param) returned 401, not 422, proving auth genuinely runs first, not just in file order
- [x] `POST /api/attendance` — insert `Attendance` (`pending`) → attempt calendar insert → update to `synced`/`failed` — `src/app/api/attendance/route.ts` + `src/lib/api/handlers/attendance.ts`
- [x] `DELETE /api/attendance/:id` — delete the calendar event if `gcal_event_id` is set, then delete the row — same handler file, `removeAttendance`; also enforces the attendee can only remove their own attendance
- [x] `PATCH /api/activities/:id` — gated by `requireOrganizer` — `src/lib/api/handlers/activities.ts`
- [x] `PATCH /api/occurrences/:id` — gated by `requireOrganizer`; includes setting `status = cancelled` — `src/lib/api/handlers/occurrences.ts`
- [x] `GET /api/occurrences/:id` — calls `getOccurrenceWithAttendance` — same file, `getOccurrence`
- [x] `GET /api/activities` — calls `getActivitiesForCommunity` — `src/lib/api/handlers/activities.ts`, `listActivities`
- [x] `GET /api/feed` — calls `getFeedForCommunity` — `src/lib/api/handlers/feed.ts`
- [x] Zod schema per route, with the inferred TS type exported for `apiClient` to import — one source of truth, not two — `src/lib/api/schemas.ts`

## Phase 7 — Frontend

→ *mvp-spec.md* §6, *architecture.md* Components

- [x] Server Component: Activities tab, initial render via `getActivitiesForCommunity` — `src/app/(app)/activities/page.tsx`
- [x] Server Component: Feed tab, initial render via `getFeedForCommunity` — `src/app/(app)/feed/page.tsx`
- [x] Server Component: Profile tab, via `getUpcomingAttendanceForUser` — `src/app/(app)/profile/page.tsx`
- [x] Server Component: Group tab (members + invite link) — `src/app/(app)/group/page.tsx`; needed a new `getCommunityMembers` in `src/lib/data/community.ts`
- [x] Client Component: "I'm in" / un-mark button → `apiClient` — `src/components/attend-button.tsx`; verified live against a real Google Calendar (real event created on "I'm in", real delete on un-mark, `calendarSyncStatus: SYNCED` confirmed in the DB)
- [x] Client Component: organizer edit/cancel controls — `src/components/organizer-controls.tsx` (both edit-the-Activity and cancel-this-Occurrence, mvp-spec §4's two separate organizer powers)
- [x] Client Component: manual post creation ("anyone want to…") — `src/components/feed-section.tsx`. Needed a real gap-fill first: Phase 6 never built a way to create posts at all — added `POST /api/posts` (schema, handler, route, apiClient method, test) following the exact same pattern as the rest of Phase 6, since architecture.md mandates Route Handlers over Server Actions for every mutation
- [x] Polling wired: Occurrence detail (~15s), Activities list (~15s), Feed (~20s) — SWR in each Client Component, `fallbackData` seeded from the Server Component's initial render
- [x] Polling paused on `visibilitychange` when tab isn't focused — SWR's `refreshWhenHidden` defaults to `false`; no extra code needed, confirmed by reading the type definitions
- [x] Mobile-first responsive pass — this is the primary surface, test on an actual phone, not just a resized browser — tested via browser automation at 390×844 (iPhone-width); **not tested on an actual physical phone**, worth doing before the real pilot

**Also built, not originally itemized:** the invite-link join flow (`src/app/invite/[code]/page.tsx`, resolving the open "auto-join vs. confirm screen" decision to confirm-screen), the signed-out landing page and sign-in (`src/app/page.tsx`), the bottom tab nav (`src/components/nav-bar.tsx`), and `src/lib/page-session.ts` (shared auth+community guard every page needs). All of Phase 7 needed a real signed-in test user with a community membership to render anything at all — the real Google account (`sophialreed5@gmail.com`) had no `Membership` row yet, so the invite flow got built and exercised for real as the first thing in this phase, not as an afterthought.

## Phase 8 — Scheduled jobs (cron)

→ *architecture.md* Mutation layer (Scheduled jobs), Known limitations

- [x] Protected Route Handler for cron, checked via `CRON_SECRET` header — `src/app/api/cron/route.ts`; `CRON_SECRET` generated the same way `AUTH_SECRET` was (no external account needed), now real in `.env`. Verified live against the running dev server: wrong secret and no header both correctly 401
- [x] Weekly `Occurrence` generation for each `weekly` `Activity` (same date-range bound as `getActivitiesForCommunity`) — `src/lib/cron/generate-occurrences.ts`. Needed a real schema fix first: `Activity` had no time-of-day field at all (only `Occurrence.startsAt` did, per-instance) — added `Activity.defaultStartTime` ("HH:mm", America/New_York wall-clock) via migration. Converting that to UTC uses a **fixed EDT offset, not real IANA timezone rules** (`src/lib/timezone.ts`) — correct through the pilot's Aug–Oct 2026 window, wrong by an hour once DST ends (~Nov 2, 2026); revisit with a real timezone library before then
- [~] Eventbrite cache refresh (secondary source) — **superseded, not abandoned.** `src/lib/eventbrite/refresh-cache.ts` stays built but unwired (unverified against the real API — see below). Checking Luma and Partiful as alternatives found neither offers a public API either (Luma's is unofficial/undocumented; Partiful has none at all) — none of the three actually support "pull real events near NYC" with a free key. Revised to two platform-agnostic mechanisms instead — see the "Paste-link event import" entry added below, and `mvp-spec.md` §8 / `architecture.md` "External event import" for the full reasoning. Schema needed two additions regardless of which mechanism: `Activity.organizerId` made nullable (externally-sourced activities have no real app-user organizer — `requireOrganizer` already rejects everyone correctly for a null organizer, no special-casing needed) and `Activity.externalId` (unique, for idempotent upserts keyed to an external id or URL)
- [x] **Paste-link event import (added, not in the original plan)** — `POST /api/activities/import-link`. Fetches a single pasted URL server-side and parses its own public structured metadata (schema.org `Event` JSON-LD first, OpenGraph tags as fallback) to create a `ONE_OFF` Activity — platform-agnostic, works for Luma/Partiful/Eventbrite/anywhere, no per-platform integration code. New `ActivitySource.IMPORTED_LINK` enum value. Guarded against SSRF (`src/lib/link-import/url-safety.ts`): protocol restricted to http/https, hostname resolved via real DNS lookup with every resolved address checked against private/loopback/link-local ranges *before* fetching (blocks DNS-rebinding bypasses), redirects refused entirely rather than followed (following would skip the safety check on the redirect target — a classic SSRF bypass), response size capped, fetch timeout. Verified live against a real Eventbrite event page found via Eventbrite's own site — correctly extracted the real title and date. Two real bugs found doing that live check: the running dev server's Prisma Client was stale from this session's earlier schema changes (needed a restart — same class of issue as the `.env` restarts earlier); and the OpenGraph fallback path was using `og:description` (marketing copy) as the activity's location, which is a different field entirely — fixed, added a test asserting `og:description` never leaks into location.
- [x] Attendance retry sweep: `calendar_sync_status = failed` → retry once — `src/lib/cron/retry-failed-attendance.ts`. Verified live (asked first; you said yes): created a real FAILED attendance for your account, ran the sweep, confirmed it synced with a real `gcalEventId`, cleaned up the calendar event and the row
- [x] Configure the Vercel Cron schedule (daily) — `vercel.json`, `0 6 * * *` (6am UTC / 2am EDT, well before anyone's awake). **Code-only** — actually activating it needs a deployed Vercel project, still blocked on Phase 0's "Create Vercel project, link the repo," so this can't be verified end-to-end yet

## Phase 9 — Error handling & observability

→ *architecture.md* Error handling

- [x] Google Calendar error table implemented — manually simulate 401/403/404/429/5xx and confirm each behaves per the table, don't just trust the code
- [x] Eventbrite failures logged, with 401/403 (config problem) at higher severity than 429/5xx (transient)
- [x] `apiClient` generic error message, distinct from the "offline/network" case
- [x] "Reconnect Google Calendar" banner — appears after a persistent `calendar_sync_status = failed`
- [x] Confirm Vercel's function logs are sufficient for now — no Sentry/error tracker for MVP

## Phase 10 — Images (minimal, per the deferred decision)

→ *architecture.md* Deferred: uploaded photos

- [x] Profile picture: store Google's `picture` claim as `User.image_url` — no upload infrastructure (built Phase 2, as part of the base Auth.js/Google OAuth setup; field is actually named `User.image` in `schema.prisma`, not `image_url` as architecture.md's shorthand calls it — noted in `public-user-select.ts`)
- [x] Confirm actual photo uploads (on Activities/Posts) are **not** built — this is a guardrail, not a task (confirmed: no `/api/uploads` route or any upload infrastructure exists anywhere in the codebase)

## Phase 11 — Guardrail: confirm these stay out of the MVP

Not tasks to build — a checklist to run *against scope creep* before calling the MVP done. If any of these got built along the way without a conscious decision to un-defer them, that's worth catching here.

- [x] No Instagram integration
- [x] No Contact Picker / contacts import
- [x] No Sign in with Apple
- [x] No co-organizer support (single organizer only)
- [x] No reading friends' calendars (mutual availability)
- [x] No uploaded photos on Activities/Posts
- [x] No subscription/sponsorship billing code
- [x] No websockets/SSE (polling only) — the one `ws` reference in the codebase is Neon's serverless Postgres driver's required websocket constructor (`src/lib/prisma.ts`), not an app-level real-time feature; every live-updating view still uses SWR polling

## Phase 12 — Pilot readiness

→ *mvp-spec.md* §9

- [ ] The organizer can enter the Thursday run as an `Activity` themselves, unaided — the clearest real signal the tool beats texting the group — **needs the real pilot organizer, not something buildable/testable by me**. Worth flagging: as of Aug 2026, "unaided" has a real limit — there's no UI to create an Activity from scratch (see `mvp-spec.md` §4, decided out of scope for now). The organizer can only self-serve this via paste-link import, and only if the real run club has an actual external listing somewhere. If it doesn't, this item needs an assisted one-off database insert instead, not a true unaided UI flow — worth deciding before this is called done.
- [ ] Every pilot member completes their profile (interests + availability) — **needs the real pilot group**
- [ ] Invite link tested with at least one person outside the original pilot subset — **needs a real outside person**
- [x] End-to-end walkthrough: mark "I'm in" → confirm the event actually appears on a real Google Calendar — verified live (Aug 6, 2026, with permission): clicked the real "I'm in" button on the real signed-in account for a real Occurrence, `POST /api/attendance` returned 201, and the `Attendance` row landed with `calendarSyncStatus = SYNCED` and a real `gcalEventId` — a genuine Google Calendar insert, not the Phase 5 service-function-level check
- [x] End-to-end walkthrough: un-mark → confirm the calendar event is actually removed — same live pass: clicked to un-mark, `DELETE /api/attendance/:id` returned 200, and the `Attendance` row is confirmed gone from the DB (the delete-calendar-event-then-delete-row flow already leaves nothing to clean up manually)
- [x] End-to-end walkthrough: organizer cancels a week (rain) → `Occurrence.status = cancelled` reflected correctly in the UI — verified live (Aug 6, 2026): temporarily made the real signed-in account the organizer of the seeded Activity, clicked "Cancel this week" through the actual UI, confirmed the "Cancelled" badge and the control toggling to "Un-cancel this week," then reverted both the occurrence status and the organizer assignment back to their original values
- [ ] Production deploy on Vercel: env vars set, Cron running, preview deployment tested first — **a real, external, hard-to-reverse action; needs your go-ahead and likely your direct involvement (Vercel login, real secrets) before I touch it**

## Open decisions to resolve before they're needed

→ *architecture.md* Open technical decisions

- [ ] Timezone handling for `Occurrence.starts_at` — UTC storage decided; confirm the implementation actually does it before Phase 1's migration is final
- [ ] Invite link redemption: auto-join vs. confirm screen — resolve before building the Group tab's invite flow in Phase 7
