# Architecture — Web App

**Draft v1** · Scope: high-level system design, web-only (no Chrome extension — see decision log) · Date: Aug 3, 2026

Companion to `mvp-spec.md`. This covers how the pieces fit together and why, not a full API/schema reference — detailed enough to start building from, not so detailed it goes stale the moment code diverges.

---

## Decision log


- **Stack philosophy: compose it yourself, not an all-in-one platform.** Considered Supabase (Postgres + Auth + dashboard in one vendor, fastest to assemble) versus Next.js + Auth.js + Prisma + Neon (more setup, but direct control over Google OAuth scopes and refresh-token storage). Chose the latter: the Calendar API integration — requesting a non-default scope and holding onto a refresh token per user — is the single trickiest, most product-critical integration in this app, and it deserves direct control rather than going through a platform's auth abstraction.
- **Calendar access is requested at signup, not deferred.** One consent screen, one OAuth moment to build. Trade-off accepted: someone can't browse the app without first agreeing to calendar write access — acceptable for a pilot with people who already trust you and already opted in.
- **Attendance is fail-soft with respect to calendar sync.** Marking "I'm in" always succeeds in the app; the calendar write is best-effort and retried/surfaced separately if it fails. See "Mutation layer" and "Retry & reconnect" below.
- **Co-organizer support is explicitly deferred (P2), not in the first build.** MVP keeps the single-organizer permission model from `mvp-spec.md`. Noted here so it isn't forgotten, not because it's hard.
- **All mutations and polling reads go through typed Route Handlers, not Server Actions.** Formalizes a real request/response contract (`/api/*`, zod-validated, consistent response envelope) from day one, rather than Next.js's Server Action RPC mechanism. Costs more upfront structure; buys a contract that survives a future mobile client or another engineer joining, without a rewrite.
- **A baseline community-membership check is built now, not deferred.** Of the three scale gaps identified below, this is the one that isn't safe to defer: fixing it later means retrofitting every existing query, not adding a layer on top. The other two (polling, cron batching) are genuinely safe to leave as documented limitations, since fixing them later is additive. See "Authorization" and "Known limitations."
- **Google Calendar and Eventbrite get separate failure-handling logic, not a shared retry utility.** They have genuinely different stakes — a revoked calendar token needs to reach the user eventually; a failed Eventbrite fetch never should. See "Error handling."
- **User-facing mutation errors show one generic message, not per-error-type copy.** Simplest to build and consistent; the fail-soft calendar path already absorbs the one failure mode that would otherwise need special-cased messaging. Revisit if specific errors (e.g. a full Occurrence) become common enough that "something went wrong" stops being good enough.
- **The Activities list and Feed poll for live updates too, not just the Occurrence detail view.** Consistent live-updating feel across the app rather than only inside a detail page — two more lean polling endpoints, each backed by its own shared, deliberately non-duplicated data-access function (see "Data access").
- **List and detail views get separate, differently-scoped data-access functions rather than one shared function for everything.** Consolidation stops at "same shape, multiple callers" — extending it to "different shapes, one function" would just relocate the over-fetching problem instead of fixing it.
- **Sign in with Apple is deferred entirely, not added alongside Google now.** Apple has no third-party OAuth Calendar API, so Apple sign-in without a calendar answer would let people sign up with no path to the core loop. See "Deferred: Sign in with Apple."
- **`Activity.category` is a fixed, small enum, not freeform text.** Was freeform originally; converted once the Activities tab needed a type filter. A fixed set is what makes the filter UI a handful of chips instead of a dropdown of dozens of near-duplicate strings — the trade-off is organizers/importers can't invent their own category, only pick from `FITNESS` / `OUTDOORS` / `ARTS_CULTURE` / `SOCIAL` / `OTHER`. See "Data access."
- **Profile interests reuse `ActivityCategory` instead of a separate `Interest` taxonomy.** `mvp-spec.md`'s original `Interest` model (freeform labels — running, cycling, climbing…) was in the schema but never wired to a UI. Building it as originally specified would have needed a second, unmapped vocabulary from `Activity.category` to make "activities matching your interests" work at all. Dropped `Interest` entirely; added `User.interestedCategories ActivityCategory[]` instead, so matching is a direct set-membership check, not a fuzzy mapping between two taxonomies that don't actually correspond. Coarser than "running vs. cycling," but that granularity was never built or used by anything.
- **Paste-link imports get an organizer (the importer); other imports still don't.** Originally no `IMPORTED_LINK` activity had an organizer, same as Eventbrite-sourced ones. Revisited once a concrete case (someone pasting their own birthday's Partiful link) showed that was wrong for this path specifically — unlike Eventbrite, a real app user chose to paste this one, and should be able to fix or cancel it afterward. Set on create only; re-pasting the same URL (an upsert, keyed on `externalId`) doesn't reassign ownership to whoever re-pasted it.
- **Activities tab interest/availability signals are soft, never a filter.** Both could have hidden non-matching results the way `category`/`dateRange`/`timeOfDay` do. Chose highlight/sort (interests) and dim-not-hide (availability) instead — hiding on a stale or carelessly-set availability preference risked someone missing a friend's activity entirely, which is worse than an unsorted list. See "Data access."

## System overview

```
┌─────────────────────────────┐
│   Browser (Next.js client)  │  React Server Components for reads,
│   responsive, mobile-first  │  Client Components for "I'm in" / RSVP actions
└───────────────┬─────────────┘
                │ HTTPS
┌───────────────▼─────────────────────────────────────────────┐
│  Next.js server (Vercel)                                     │
│                                                                │
│  ┌──────────────┐  ┌────────────────────┐  ┌───────────────┐ │
│  │  Auth.js      │  │  Route Handlers     │  │  Scheduled    │ │
│  │  Google OAuth │  │  /api/* — zod-      │  │  jobs         │ │
│  │  + Calendar   │  │  validated, auth-   │  │  (Vercel Cron)│ │
│  │  scope        │  │  checked mutations  │  │               │ │
│  └──────┬────────┘  └──────────┬──────────┘  └───────┬───────┘ │
└─────────┼───────────────────────┼─────────────────────┼────────┘
          │                       │                     │
          ▼                       ▼                     ▼
   ┌─────────────┐        ┌──────────────┐      ┌───────────────┐
   │ Google       │        │  Prisma ORM   │      │ Google Calendar│
   │ OAuth        │        │      │        │      │ API (insert/  │
   │ consent      │        │      ▼        │      │ delete events)│
   └─────────────┘        │  Neon Postgres │      └───────────────┘
                           └───────────────┘
                                                    ┌───────────────┐
                                                    │ Eventbrite API │
                                                    │ (secondary,    │
                                                    │  cron-fetched) │
                                                    └───────────────┘
```

One deployable app (Next.js on Vercel), one database (Neon Postgres via Prisma), two external APIs it talks to (Google Calendar, Eventbrite). No separate backend service, no message queue, no extension — deliberately boring for a solo build.

## Components

**Frontend — Next.js App Router.** Server Components render the initial Feed and Activities list (data fetched directly via Prisma on the server, no separate API round-trip needed for the first load). Client Components handle anything interactive and mutating: the "I'm in" button, posting, the organizer's edit/cancel controls. Mobile-first responsive layout — this is the primary surface, not a secondary one.

Three views update near-real-time via **client-side polling** (SWR or React Query): the Occurrence detail view (`GET /api/occurrences/:id`, ~15s), the Activities list (`GET /api/activities`, ~15s — friend-count badges update without opening each item), and the Feed (`GET /api/feed`, ~20s). Not websockets: a websocket connection needs a persistent server, which doesn't fit Vercel's serverless functions without adding a managed real-time vendor (Pusher, Ably, Supabase Realtime) — exactly the kind of extra platform dependency the "compose it yourself" stack choice was trying to avoid. Polling is paused via the page's `visibilitychange` event when the tab isn't focused, so it isn't burning requests in a background tab. Revisit with real websockets/SSE only if polling frequency ever becomes a real cost or staleness problem at higher scale (see "Known limitations").

**Auth — Auth.js (NextAuth) with the Google provider.** Requests scopes beyond the default `openid email profile`: adds `https://www.googleapis.com/auth/calendar.events`. The Prisma adapter persists the resulting `Account` row per user, including `access_token`, `refresh_token`, and `expires_at`. Auth.js's Google provider is configured with `access_type: "offline"` and `prompt: "consent"` so a refresh token is actually issued (Google only returns one on the *first* consent unless you force the prompt) — worth getting right early, since a missing refresh token quietly breaks calendar writes days later.

**Data layer — Prisma → Neon Postgres.** Schema mirrors `mvp-spec.md` §7: `User`, `Availability`, `Community`, `Membership`, `Activity`, `Occurrence`, `Attendance`, `Post`, `Reply`, `Like`, plus Auth.js's own `Account`/`Session` tables. No separate `Interest` table — `User.interestedCategories` is a Postgres array of `ActivityCategory` values directly on `User` (see Decision log). `Attendance` gains one field beyond the original spec: `calendar_sync_status` (`pending`\|`synced`\|`failed`), needed to support fail-soft calendar writes (see Mutation layer). `User` gains `image_url`: Google's OAuth response already includes a `picture` claim for the signed-in account's photo — stored directly as a string, no file storage service needed for profile pictures at all. `Activity` has grown several fields beyond the original spec, added across Phase 7–8 as the filter system and external-import work landed: `category` became a fixed `ActivityCategory` enum instead of freeform text (see Decision log); `organizerId` is nullable (Eventbrite-sourced activities have no real app user organizing them; paste-link imports do get one — the importer — see Decision log); `defaultStartTime` (`"HH:mm"` NY wall-clock) gives the cron job a canonical time-of-day for generating future `Occurrence` rows; `externalId` (unique) supports idempotent upserts for both Eventbrite-sourced and paste-link-imported activities; `source` gained an `IMPORTED_LINK` value (see "External event import"). Neon's serverless driver is used (not a long-lived pooled connection) since Vercel's functions are also serverless — a normal `pg` pool would exhaust connections under concurrent invocations.

## API contract

Every mutation, and every polling read, goes through a typed Route Handler under `/api/*` — not a Server Action. Each handler follows the same shape, in the same order, every time:

1. **Auth check** — is there a valid session at all (Auth.js middleware).
2. **Input validation** — a zod schema parses the request body/params; a malformed request never reaches business logic. The same zod schema's inferred TypeScript type (`z.infer<typeof schema>`) is exported and imported by the client's fetch wrapper, so the client and server share one source of truth for shapes without adding a separate codegen step or a dependency like tRPC.
3. **Authorization check** — see below. Runs *before* any data is touched, not as an afterthought.
4. **Business logic**, then a consistent response envelope: `{ data }` on success, `{ error: { code, message } }` on failure, with the HTTP status matching the error kind (401/403/404/422/500).

The client never calls `fetch` directly against `/api/*` — it goes through a small typed `apiClient` module, so there's exactly one place in the codebase that knows the API's shape.

## Authorization

A single helper, `requireCommunityMembership(userId, communityId)`, is called at the top of every Route Handler that touches `Activity`, `Occurrence`, `Attendance`, or `Post` data — before any query runs. A second helper, `requireOrganizer(userId, activityId)`, gates the organizer-only edit/cancel actions. Both throw a typed error the response envelope turns into a 403.

This is the one piece of "scaling for later" done now rather than deferred: retrofitting a membership check after queries are already written ad hoc means touching every query in the codebase to find and fix the ones that forgot it. Writing every query through these two helpers from the first line of code costs almost nothing today and is the difference between "add a second community" being a config change versus a security audit.

## Joining a community

No auto-join anywhere — `Membership` rows are only ever created by explicitly confirming on the `/invite/[code]` screen (see "Invite link redemption" in Open technical decisions, resolved Phase 7). Signing in and having a valid invite link loaded are both necessary but neither alone is sufficient:

```mermaid
flowchart TD
    A[Visit the app] --> B{Signed in?}
    B -- No --> C["Sign in with Google<br/>(also grants Calendar access)"]
    C --> D{Member of this<br/>deployment's Community?}
    B -- Yes --> D
    D -- Yes --> E["/activities<br/>normal app access"]
    D -- No --> F["'You're signed in, but not\nin a group yet' screen"]
    F --> G["Visit /invite/&lt;code&gt;"]
    G --> H{Signed in?}
    H -- No --> C
    H -- Yes --> I{Already a member?}
    I -- Yes --> E
    I -- No --> J["'Join &lt;Community&gt;?'<br/>confirm screen"]
    J -- Click Join --> K[Membership row created]
    K --> E
```

**Dev and production don't share a `Community`.** Each deployment has its own database (see "Deployment & environment"), so local dev's "Pilot Community" and production's "Pilot Community" are unrelated rows in unrelated databases that merely happen to share the invite code string `pilot-community` — joining one has no effect on the other. Worth remembering before assuming a membership or Activity created in one environment shows up in the other.

## Data access

Every read pattern the app actually has gets **one** function, reused by every caller that needs that exact shape — not a mega-function covering everything, since a list view and a detail view legitimately need different projections, and forcing them to share would just move the over-fetching problem rather than fix it.

| Function | Returns | Callers |
|---|---|---|
| `getOccurrenceWithAttendance(occurrenceId)` | One Occurrence, full attendee list | Occurrence detail Server Component; `GET /api/occurrences/:id` polling |
| `getActivitiesForCommunity(communityId, { from, to }, viewerUserId?, filters?)` | Activities + next Occurrence + attendance **count** + up to 3 friend avatars — not full attendee records | Activities tab Server Component; `GET /api/activities` polling |
| `getFeedForCommunity(communityId, { cursor, limit })` | Paginated Attendance + Post entries, reverse-chron | Feed Server Component; `GET /api/feed` polling |
| `getUpcomingAttendanceForUser(userId)` | The signed-in user's own future Attendance rows | Profile tab Server Component |

`getActivitiesForCommunity` and `getFeedForCommunity` are deliberately leaner than `getOccurrenceWithAttendance` — a list card needs a count and a few avatars, a detail view needs everyone. That's why there are four functions and not one: consolidating *should* stop at "same shape, multiple callers," not extend to "different shapes, forced into one."

Writes get the same treatment: `POST /api/attendance`, the cron retry sweep (`calendar_sync_status = failed` rows), and anything else that touches `Attendance` share one `lib/data/attendance.ts` module rather than each writing its own Prisma calls — not because they're duplicated today, but so they can't quietly diverge the way the Occurrence-detail read would have without this pattern.

**Bounds, so the two list queries can't grow unbounded.** Neither was specified before this review — worth being explicit these were gaps, not deliberate omissions:
- `getActivitiesForCommunity` takes a `{ from, to }` date range — current + next ~2 weeks by default, not every Occurrence ever created.
- `getFeedForCommunity` is cursor-paginated (e.g. 20 items per page), not "everything, reverse-chron."

**No N+1 queries.** `getActivitiesForCommunity` returns multiple Activities, each needing its next Occurrence and an attendance count — the trap is a loop that queries once per Activity. It has to be one batched query (a single Prisma call with the right `include`/aggregate) that returns everything the list needs in one round trip.

**Activities tab filtering** (`filters?: { category?, timeOfDay? }`, `src/lib/data/activity-filters.ts`; date range is a separate preset resolved by the caller into the existing `{ from, to }` bound, not a new param on this function). Additive by design — each filter is one optional field plus one query/match branch, not a generic plugin system, so adding one later touches: the preset/bucket definition and its resolve/match function in `activity-filters.ts`, one optional field on `ActivitiesQueryInput` (`schemas.ts`), one more branch here. `category` pushes into the Prisma `where`; `timeOfDay` can't (Prisma has no "hour in a given timezone" query operator), so occurrences are fetched bounded (`take: 20`, not unbounded) and matched in application code instead. One non-obvious rule: when a `timeOfDay` filter is active and none of an Activity's occurrences in the window match, the Activity is dropped from the results entirely rather than returned with `nextOccurrence: null` — the latter briefly shipped and looked like a bug (a blank card with no time/button) rather than "no evening events," caught live and fixed. Without an active `timeOfDay` filter, an Activity with nothing scheduled in the window still returns with `nextOccurrence: null` — pre-existing, unrelated behavior, left alone.

**Activities tab interest/availability signals** — deliberately not filters (see Decision log). When `viewerUserId` is given, `getActivitiesForCommunity` batch-fetches that viewer's `interestedCategories` and `Availability` rows in the same `Promise.all` as the existing attendance lookup (still O(1) queries regardless of activity count) and adds two fields, both purely additive — nothing they touch is ever excluded from the results the way `category`/`timeOfDay` filters can exclude:
- `matchesInterest: boolean` per Activity — its `category` is one the viewer marked as an interest. Drives sorting (matches first) and a highlight badge on the card.
- `nextOccurrence.viewerUnavailable: boolean` — the viewer explicitly marked that Occurrence's NY-local day-of-week (`utcToNyDayOfWeek`, `src/lib/timezone.ts`, same fixed-offset approach and DST caveat as `utcToNyHour`) unavailable. A day with no `Availability` row is available by default, so a viewer who's never touched their availability never sees anything dimmed. Drives reduced-opacity styling on the card, never removal.

The results array is sorted (`matchesInterest` first, then soonest `nextOccurrence.startsAt`, nulls last) but never filtered by either signal — an Activity a viewer is unavailable for still needs to be visible, just deprioritized, or a friend's plan could disappear from view over a stale or careless availability toggle.

**A shared "safe" user projection.** Anywhere a `User` gets joined into a result — attendee avatars, feed authorship, group member lists — the query uses one constant, not an ad hoc `include`:

```ts
const PUBLIC_USER_SELECT = { id: true, name: true, image_url: true } as const;
```

OAuth tokens already live on Auth.js's separate `Account` table, not on `User` — so a naive `include: { user: true }` can't leak a token today. But nothing currently *guarantees* a future query won't accidentally join `Account` in too; a named, reused projection is what actually prevents that, not just the current table layout.

## Mutation layer

The core mutation: marking "I'm in" (`POST /api/attendance`) (a) writes an `Attendance` row immediately with `calendar_sync_status = pending`, and returns success to the user right away — RSVPing never waits on Google. (b) In the same request, attempts the Google Calendar insert; on success, updates the row to `calendar_sync_status = synced` with the returned `gcal_event_id`; on failure, sets `calendar_sync_status = failed` and leaves `gcal_event_id` null. The client never talks to Google directly. Un-marking (`DELETE /api/attendance/:id`) reverses it: if a `gcal_event_id` exists, delete the calendar event, then delete the `Attendance` row. Organizer-only routes (`PATCH /api/activities/:id`, `PATCH /api/occurrences/:id`, `DELETE /api/activities/:id`) run `requireOrganizer` before anything else — never trust a client-side "am I the organizer" check alone. `DELETE /api/activities/:id` (added Phase 8, alongside the filter work, once "should anyone be able to import/delete" surfaced the gap that no delete path existed at all) has one extra step before the DB cascade: it looks up every `Attendance` under the Activity's Occurrences that has a `gcal_event_id`, and deletes each real Google Calendar event first — otherwise the cascade (`Activity` → `Occurrence` → `Attendance`, `onDelete: Cascade`) would silently orphan those events on the affected users' actual calendars.

**Retry & reconnect.** The daily cron job (see Scheduled jobs) also sweeps `Attendance` rows with `calendar_sync_status = failed` and retries the calendar insert once. If it fails again — the common cause is a revoked/expired refresh token — the user sees a small "reconnect Google Calendar" banner next time they load the app, rather than the failure being silent forever. This is the direct consequence of choosing fail-soft: the app always feels like it worked, but sync problems need *somewhere* visible to surface, or they rot invisibly.

**The reconnect banner itself** (built Phase 9): `src/lib/data/attendance.ts`'s `hasFailedCalendarSync(userId)` is a lean existence check — not the full failed rows the cron sweep needs — called from the shared `(app)` layout (`src/app/(app)/layout.tsx`) on every page load, so it shows regardless of which tab the user lands on, not just one specific view. The fix is the same Google sign-in flow used at signup, not a separate "reconnect" OAuth path: `src/auth.ts`'s Google provider always requests `prompt: "consent"`, so re-invoking `signIn("google")` for an already-signed-in user forces a fresh consent screen and a new `refresh_token`, which the existing `events.signIn` hook (see Auth section above) persists onto the same `Account` row. No new auth logic needed — reusing that hook is exactly why nothing else had to change to support this.

**Profile mutations (`GET`/`PATCH /api/profile`)** are simpler than everything else in this section — no authorization check beyond "signed in," since a user only ever reads/writes their own profile (`userId` comes from the session, never a path param). `PATCH` accepts `interestedCategories` and `availability` independently (either, both, or neither can be present in one request) — `interestedCategories` replaces the set outright, `availability` upserts only the days included, keyed on `@@unique([userId, dayOfWeek])`, leaving other days' rows untouched.

**Google Calendar service — a thin wrapper module.** Given a user's stored refresh token, gets a fresh access token (Google's tokens expire hourly), then calls `events.insert` / `events.delete` scoped to `calendar.events` only. Isolated in one module so token-refresh handling and error cases (revoked access, expired refresh token) live in one place, not scattered across every action that touches the calendar.

**Scheduled jobs — Vercel Cron.** One daily job, three responsibilities: (1) for every `weekly` `Activity`, ensure the next ~2 weeks have `Occurrence` rows generated (`src/lib/cron/generate-occurrences.ts`); (2) sweep `Attendance` rows stuck `calendar_sync_status = failed` and retry once (`src/lib/cron/retry-failed-attendance.ts`, see Retry & reconnect above); (3) refresh the Eventbrite cache for one-off races/festivals — built (`src/lib/eventbrite/refresh-cache.ts`) but not wired in yet, pending real API access verification (see External event import, below). Cron hits a protected Route Handler (`src/app/api/cron/route.ts`, checked via a `CRON_SECRET` bearer token, not public) rather than running arbitrary scripts — keeps it inside the same deployable app.

## External event import

Revised during Phase 8's build after discovering Eventbrite's public event-search API was restricted around 2019, and that neither Luma nor Partiful offer a comparable public API (Luma's is unofficial/undocumented; Partiful has none) — see `mvp-spec.md` §8 for the full reasoning. Two platform-agnostic mechanisms instead of a platform-specific integration:

**Paste-link import.** `POST /api/activities/import-link` — given a URL, fetches that single page server-side and parses its own public structured metadata: schema.org `Event` JSON-LD first (most platforms that care about SEO publish this — explicit `startDate`, `location`, `name`), falling back to OpenGraph tags (`og:title`, `og:description`, `og:image`) when JSON-LD isn't present. Creates a `ONE_OFF` `Activity` (`source = IMPORTED_LINK`, `externalId` set to the canonicalized URL for idempotency — pasting the same link twice updates the same `Activity` rather than duplicating it) plus its `Occurrence`. `organizerId` is set to the importing user, on create only (see Decision log) — unlike Eventbrite-sourced activities, where nobody in the app organizes it and `requireOrganizer` correctly rejects everyone for a null organizer, a paste-link import always has a real person who chose to add it, and they can edit or cancel it afterward. Visibility, though, is still all-or-nothing within the one community the importer belongs to — the app has no concept of a partial guest list scoped to fewer than the whole community, so it can't actually match a source platform's real invite list. Real risk, not just a theoretical gap: pasting a link to a private/invite-only event (a friend's birthday Partiful, say) publishes it as a persistent, community-wide Activity — a meaningfully different exposure than the one-time, ephemeral link-preview sharing it into a text thread would produce. Mitigated (Aug 2026) with a client-side confirm step in `ImportLinkForm` (`src/components/activities-list.tsx`) — both a persistent inline notice on the form and a confirmation dialog on submit — making the tradeoff explicit rather than silent. Doesn't solve the underlying gap (matching a source platform's actual guest list is a real, separate feature — per-Activity visibility scoping, deferred, see `mvp-spec.md` §4), just makes sure nobody hits it by accident.

Fetching an arbitrary user-submitted URL server-side is a real SSRF surface — someone could submit a cloud metadata endpoint or an internal address to probe infrastructure from the server. Guarded in `src/lib/link-import/`: protocol restricted to `http`/`https`, the hostname is resolved via real DNS lookup and every resolved address checked against private/loopback/link-local ranges *before* any fetch happens (blocks DNS-rebinding-style bypasses, not just a literal private IP typed into the URL), plus a response size cap and a fetch timeout.

**Calendar-feed subscription — direction only, not built yet.** For sources with actual ongoing volume (a run club's Luma calendar, say) rather than one-off links, the plan is to subscribe once to that source's public iCal feed and let the existing daily cron pull new events automatically — the same `WEEKLY`-generation pattern already built, just fed from an external calendar instead of an internally-defined `dayOfWeek`. Not started: which platforms actually expose a public iCal feed without requiring the viewer to be logged in hasn't been verified yet, and shouldn't be assumed — the whole reason this section exists is that the previous assumption (Eventbrite's search API) turned out to be wrong.

## Error handling: external API failures

Google Calendar and Eventbrite fail in different ways and matter to different audiences — one is user-facing and product-critical, the other is background content that nobody notices if it's a day stale. They're handled with separate logic on purpose, not a shared retry utility, so each policy can match its actual stakes.

### Google Calendar

| Error | What it means | App behavior |
|---|---|---|
| 401 (expired access token) | Normal — access tokens expire hourly | Refresh via the stored `refresh_token`, retry once. Invisible to the user. |
| 401/403, `invalid_grant` / access revoked | User removed the app's calendar access in their Google account | No further auto-retry. `calendar_sync_status = failed`; surfaces the "reconnect Google Calendar" banner (see Retry & reconnect, above). |
| 403, quota/rate-limit reason | Transient — a Google-side limit, not a real failure | Retry with exponential backoff (3 attempts: ~500ms / 1s / 2s). Still failing after that → leave it to the nightly cron sweep. |
| 404/410 on delete | Event already gone (e.g. user deleted it manually in Google Calendar). Confirmed against the real API during Phase 5 build: Google returns **410 Gone**, not 404, when the event was already deleted — 404 alone doesn't cover the actual idempotent-delete case. | Treat as success — clear `gcal_event_id`, no error surfaced. Deletes are idempotent by design. |
| 429 | Rate limited | Same backoff policy as the 403 quota case. |
| 500/502/503 | Google-side outage | Same backoff policy; nightly cron retry is the final backstop. |

This classification and retry logic lives entirely inside the existing Google Calendar service module (see Mutation layer) — nothing that calls it needs to know the difference between a 429 and a 503, only whether the call ultimately succeeded.

### Eventbrite

Eventbrite is a secondary, cron-fetched source (`mvp-spec.md` §8) — no failure here should ever be user-facing. The policy is simpler on purpose: any error (401/403, 429, 5xx) is logged and the run is skipped, retried automatically on the next day's cron. The one distinction worth keeping: a 401/403 usually means a bad or expired API key — a configuration problem, not a transient one — so it's logged at a higher severity than a rate limit or outage, purely so it's noticeable in Vercel's function logs rather than blending into routine transient noise. Still nothing the app shows a user.

### Internal `/api/*` failures

The response envelope (see API contract) already gives every Route Handler a consistent `{ error: { code, message } }` shape. The client's `apiClient` module maps any error it doesn't have a specific case for to one generic, friendly message ("Something went wrong — try again") rather than showing the raw code or server message. A request that never reaches the server at all (offline, DNS, etc.) is treated as a distinct case — "Couldn't reach the server, check your connection" — since it's a meaningfully different problem than one the server received and rejected.

The one deliberate exception to "the user sees an error" is the calendar-sync step inside `POST /api/attendance` — that failure is fail-soft by design (see Mutation layer) and is never shown as an error, only eventually as the reconnect banner if it persists.

### Observability

At pilot scale, Vercel's built-in function logs are the only observability tool — no dedicated error-tracking service (Sentry or similar) yet. Deliberate, not an oversight, in keeping with "boring for a solo build": add one once debugging needs more than reading logs for a specific request, e.g. once there's more than one community and failures need to be triaged by which one they affect.

## Core loop, traced end to end

1. User loads the Activities tab → Server Component calls `getActivitiesForCommunity` for the user's `Community`, rendered server-side on first load.
2. User taps "I'm in" on Thursday's run → `POST /api/attendance` fires: auth check, zod validation, `requireCommunityMembership`, then insert `Attendance` (`calendar_sync_status = pending`), attempt the Google Calendar insert, update the row to `synced` or `failed` based on the result. The response returns as soon as the `Attendance` row is written — the user isn't kept waiting on Google.
3. Client-side polling (~15s, paused when the tab isn't focused) picks up the change and any friends' changes without a manual reload.
4. Any friend with the same `Occurrence` open sees the updated attendee list within one polling interval.
5. Un-marking reverses step 2: delete the calendar event if `gcal_event_id` is set, then delete the `Attendance` row.
6. If step 2's calendar insert failed, the nightly cron retries it; a second failure surfaces a reconnect banner to that specific user (see Retry & reconnect).

## Deployment & environment

- **Vercel** — hosts the Next.js app, runs the serverless functions for Route Handlers, runs Cron.
- **Neon** — Postgres, separate from Vercel; connected via its serverless driver, not a traditional connection pool.
- **Env vars:** `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`, `EVENTBRITE_API_KEY`, `EVENTBRITE_ORGANIZATION_ID`, `CRON_SECRET`. See `.env.example` for where each one comes from.
- No separate staging environment for the pilot — Vercel's preview deployments per branch are enough at this scale.

## Known limitations (documented on purpose, safe to defer)

Two real scale ceilings exist in this design. Both are called out explicitly here so "fine for the pilot" doesn't quietly turn into "we didn't know." Both are also **additive fixes, not rewrites** — the reason they're safe to leave for later is that fixing them means adding something, not restructuring what's already built.

| Limitation | What breaks, and when | The fix later | Why it's not a rewrite |
|---|---|---|---|
| Client-side polling | Now three polling endpoints (Occurrence detail, Activities list, Feed), so request volume grows faster than a single endpoint would — still roughly linear in concurrent active users. Fine at pilot scale (a handful of people); worth watching once several communities are active at once. | Swap the polling fetch in the `apiClient` for SSE or a managed real-time vendor (Pusher/Ably/Supabase Realtime), one endpoint at a time if needed rather than all three together. | Each Route Handler already returns the right data shape via its shared data-access function (see "Data access") — only the transport (poll vs. push) changes. The API contract doesn't change. |
| Cron does recurrence-generation for all Activities in one invocation | Fine at pilot scale (one Activity). Risks hitting Vercel's serverless execution-time limit once Activities number in the hundreds+. | Batch the cron job (process N Activities per invocation, paginate) or move to a queue-based worker. | The generation logic itself doesn't change, only how it's invoked/chunked. `Occurrence` rows are generated the same way either way. |

## Deferred: uploaded photos (activity photos, post images)

Not built in the MVP — profile pictures come free from Google's account photo (see Data layer), but organizer-uploaded activity photos and photos attached to posts are a real gap, deliberately deferred rather than built now. Documented here, not just in `mvp-spec.md`, because it affects the architecture directly: object storage is a different kind of dependency than anything else in this stack.

**The plan for when it's built:** [Vercel Blob](https://vercel.com/docs/storage/vercel-blob) — not S3, Cloudflare R2, or Supabase Storage — because it's the same vendor already hosting the app, meaning no new account, dashboard, or credential set to manage, consistent with the "boring for a solo build" bias elsewhere in this doc. The upload flow would be a dedicated `POST /api/uploads` Route Handler issuing a short-lived presigned upload URL, gated by the same `requireCommunityMembership`/`requireOrganizer` helpers already used everywhere else (see Authorization) — not a new authorization pattern, the existing one applied to a new resource.

**Why deferring this now doesn't risk a rewrite:** file storage is orthogonal to the Postgres schema. Adding it later means one additive migration (a nullable `photo_url` column on `Activity` and `Post`) plus one new Route Handler — it doesn't touch `Attendance`, the calendar integration, or any existing query. Contrast this with the authorization gap from earlier, which *was* built now precisely because it would have required touching every existing query to retrofit; this doesn't have that shape.

## Deferred: Sign in with Apple

Not built in the MVP — Google-only login for now, and deliberately deferred as a whole, not just the calendar part of it.

**Why it's not a simple addition later.** Sign in with Apple gives identity only — name and email, nothing else. Unlike Google, Apple has no equivalent OAuth Calendar API a third-party web app can integrate with — there's no "request calendar scope" flow for Apple the way there is for Google. That means the current MVP decision to bundle calendar consent into the signup OAuth screen (see Decision log) only works because signup *is* the Google flow. The moment Apple becomes a valid way to sign up, calendar connection has to become its own separate step for that path, prompted after login rather than part of it — and even then, it still routes through connecting a Google account, because Google remains the only real calendar integration this app has.

**The two real options whenever this gets built:**
1. Apple sign-in for identity, then a required "connect your Google Calendar" step immediately after — works today with zero new calendar infrastructure, but means an "Apple" user still ends up needing a Google account anyway.
2. A genuine Apple/iCloud calendar integration — realistically a one-way, subscribable `.ics`/`webcal://` feed rather than a real "insert event" API call, since Apple doesn't expose anything closer to Google's model for third parties. Meaningfully lower-fidelity (a subscribing calendar app refreshes on its own schedule, not instantly), not the same feature rebuilt for a different platform.

Neither is built now. Documented here so "let's just add Apple sign-in" doesn't get treated as a small, symmetric addition to the Google flow later — it isn't one.

## Explicitly out of scope for this architecture

Matches the phased roadmap in `mvp-spec.md` §10 — not because these are hard, but because building them now would be solving problems the pilot hasn't hit yet:

- Reading friends' calendars (mutual-availability, Phase 2) — a second, harder OAuth consent flow per person
- A full role/permission system across many communities (admin vs. member, transferable organizer rights) — the baseline `requireCommunityMembership`/`requireOrganizer` checks exist from day one (see "Authorization"), but roles beyond "member" and "organizer" aren't needed until there's more than one community actually running
- Payments/billing infrastructure for §14's sponsorship/subscription plan — not built until there's usage to monetize

## Open technical decisions

Everything that was open in earlier drafts of this doc has since been resolved by actual builds — see below. Nothing is currently open; this section is kept (empty of live items) so a future decision has an obvious place to land rather than getting buried in the Decision log.

**Resolved this pass, noted for traceability:** revoked/expired refresh tokens are handled by the fail-soft + retry + reconnect-banner design above, not left open; co-organizer support is deferred to P2 rather than built now (§ Decision log). **Invite link redemption** (resolved during Phase 7 build): an explicit "join" confirmation screen, not silent auto-join. The one-click cost is negligible — the user has already been through Google's OAuth consent screen by the time they'd see it — and a named confirmation ("Join Pilot Community?") is clearer than a link that silently enrolls someone in a community the moment it loads, especially since `/invite/[code]` has to be visitable while signed out too (redirects through sign-in first, then back to the same confirm screen).

**Timezone handling for `Occurrence.starts_at`** (resolved during Phase 8 build, `src/lib/timezone.ts`): store `starts_at` in UTC as planned, but conversion is NY-wall-clock-in, fixed-UTC-4-offset-out (`nyWallClockToUtc`), not a real IANA timezone conversion — the app is NYC-scoped per `mvp-spec.md`, so this was cheaper than pulling in a timezone library. **Known limitation, not fixed:** the fixed offset is wrong for the ~4 months of the year NY is on EST (UTC-5) — events generated during that window will show an hour off. Documented in code rather than silently shipped; revisit with a real `Intl`/timezone-aware conversion (or a library like `date-fns-tz`) before this matters past a single-timezone pilot, or before EST season is reached with real usage.
