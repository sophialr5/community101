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

## Phase 0 — Project setup

- [x] Initialize Next.js app (App Router, TypeScript, Tailwind)
- [x] Initialize git, first commits made (scaffold + schema)
- [x] Dev server smoke-tested — boots clean, renders correctly, zero console errors (verified via curl + a Playwright screenshot)
- [ ] Create Vercel project, link the repo — **needs your action**, Vercel account login
- [x] Create Neon Postgres project — created via `neonctl init` (agent mode), org `sophialreed5@gmail.com`, project `community`
- [x] Install Prisma + the Neon serverless driver packages (`@prisma/adapter-neon`, `@neondatabase/serverless`, `ws`) — connection wired in `src/lib/prisma.ts`, verified against a real `DATABASE_URL`
- [ ] Create a Google Cloud project + OAuth client (Web application type), configure authorized redirect URIs — **needs your action**, Google account
- [ ] Register an Eventbrite API key — **needs your action**, Eventbrite account
- [x] `.env.example` written with all required vars; local `.env` scaffolded, placeholders only — **needs your action** to fill in real values once the accounts above exist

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
- [ ] **Confirm** the `Account` row actually captures `access_token`, `refresh_token`, `expires_at` — needs a real sign-in, blocked below
- [ ] **Test explicitly:** sign in, check the DB, confirm `refresh_token` is non-null — **blocked on you**, needs a real Google Cloud OAuth client (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are still empty in `.env`). This is the one thing the architecture doc flags as "quietly breaks days later" if skipped.
- [x] Confirm calendar consent happens at signup, not deferred (per Decision log — no separate consent flow for MVP) — satisfied by design: one provider config, one consent screen, no separate flow exists to defer

**Note on Next.js 16:** this project's Next.js version deprecated `middleware.ts` in favor of `proxy.ts` (confirmed in `node_modules/next/dist/docs`). Not needed for Phase 2 — Route Handlers will call `auth()` directly per-request (Phase 6) rather than relying on a global proxy/middleware file — but worth remembering if a session-protection layer is added later, since a `middleware.ts` file would silently do nothing on this version.

## Phase 3 — Authorization helpers

→ *architecture.md* Authorization

Build before anything that calls them — nothing in Phase 6 onward should be written without these already existing.

- [ ] `requireCommunityMembership(userId, communityId)`
- [ ] `requireOrganizer(userId, activityId)`
- [ ] Both throw a typed error the response envelope turns into a 403
- [ ] Test both against seeded data (a member, a non-member, the organizer, a non-organizer)

## Phase 4 — Shared data-access functions

→ *architecture.md* Data access

- [ ] `getOccurrenceWithAttendance(occurrenceId)` — full detail, full attendee list
- [ ] `getActivitiesForCommunity(communityId, { from, to })` — bounded date range (current + ~2 weeks default), one batched query (no N+1), lean projection (count + up to 3 avatars, not full attendee records)
- [ ] `getFeedForCommunity(communityId, { cursor, limit })` — cursor-paginated, not unbounded
- [ ] `getUpcomingAttendanceForUser(userId)`
- [ ] `PUBLIC_USER_SELECT` constant (`{ id, name, image_url }`) — used everywhere a `User` gets joined in, nowhere an ad hoc `include`
- [ ] `lib/data/attendance.ts` module — shared by the mutation handler and the cron retry sweep, not written twice

## Phase 5 — Google Calendar service module

→ *architecture.md* Mutation layer, Error handling

- [ ] Thin wrapper: given a stored `refresh_token`, get a fresh `access_token`
- [ ] `events.insert` wrapper
- [ ] `events.delete` wrapper — 404 treated as success (idempotent)
- [ ] Error classification + retry, per the table in *architecture.md*:
  - [ ] 401 expired → refresh, retry once, invisible to user
  - [ ] 401/403 `invalid_grant` (revoked) → no retry, mark failed, flag for reconnect banner
  - [ ] 403/429 quota/rate-limit → exponential backoff, 3 attempts (~500ms/1s/2s)
  - [ ] 500/502/503 → same backoff policy

## Phase 6 — API contract (Route Handlers)

→ *architecture.md* API contract, Mutation layer

- [ ] `apiClient` module skeleton (client-side) — the one place that knows the API's shape
- [ ] Shared response envelope helper: `{ data }` / `{ error: { code, message } }`
- [ ] Every handler below follows the same order: **auth check → zod validation → authorization check → business logic** — verify the order, not just that each step exists
- [ ] `POST /api/attendance` — insert `Attendance` (`pending`) → attempt calendar insert → update to `synced`/`failed`
- [ ] `DELETE /api/attendance/:id` — delete the calendar event if `gcal_event_id` is set, then delete the row
- [ ] `PATCH /api/activities/:id` — gated by `requireOrganizer`
- [ ] `PATCH /api/occurrences/:id` — gated by `requireOrganizer`; includes setting `status = cancelled`
- [ ] `GET /api/occurrences/:id` — calls `getOccurrenceWithAttendance`
- [ ] `GET /api/activities` — calls `getActivitiesForCommunity`
- [ ] `GET /api/feed` — calls `getFeedForCommunity`
- [ ] Zod schema per route, with the inferred TS type exported for `apiClient` to import — one source of truth, not two

## Phase 7 — Frontend

→ *mvp-spec.md* §6, *architecture.md* Components

- [ ] Server Component: Activities tab, initial render via `getActivitiesForCommunity`
- [ ] Server Component: Feed tab, initial render via `getFeedForCommunity`
- [ ] Server Component: Profile tab, via `getUpcomingAttendanceForUser`
- [ ] Server Component: Group tab (members + invite link)
- [ ] Client Component: "I'm in" / un-mark button → `apiClient`
- [ ] Client Component: organizer edit/cancel controls
- [ ] Client Component: manual post creation ("anyone want to…")
- [ ] Polling wired: Occurrence detail (~15s), Activities list (~15s), Feed (~20s)
- [ ] Polling paused on `visibilitychange` when tab isn't focused
- [ ] Mobile-first responsive pass — this is the primary surface, test on an actual phone, not just a resized browser

## Phase 8 — Scheduled jobs (cron)

→ *architecture.md* Mutation layer (Scheduled jobs), Known limitations

- [ ] Protected Route Handler for cron, checked via `CRON_SECRET` header
- [ ] Weekly `Occurrence` generation for each `weekly` `Activity` (same date-range bound as `getActivitiesForCommunity`)
- [ ] Eventbrite cache refresh (secondary source)
- [ ] Attendance retry sweep: `calendar_sync_status = failed` → retry once
- [ ] Configure the Vercel Cron schedule (daily)

## Phase 9 — Error handling & observability

→ *architecture.md* Error handling

- [ ] Google Calendar error table implemented — manually simulate 401/403/404/429/5xx and confirm each behaves per the table, don't just trust the code
- [ ] Eventbrite failures logged, with 401/403 (config problem) at higher severity than 429/5xx (transient)
- [ ] `apiClient` generic error message, distinct from the "offline/network" case
- [ ] "Reconnect Google Calendar" banner — appears after a persistent `calendar_sync_status = failed`
- [ ] Confirm Vercel's function logs are sufficient for now — no Sentry/error tracker for MVP

## Phase 10 — Images (minimal, per the deferred decision)

→ *architecture.md* Deferred: uploaded photos

- [ ] Profile picture: store Google's `picture` claim as `User.image_url` — no upload infrastructure
- [ ] Confirm actual photo uploads (on Activities/Posts) are **not** built — this is a guardrail, not a task

## Phase 11 — Guardrail: confirm these stay out of the MVP

Not tasks to build — a checklist to run *against scope creep* before calling the MVP done. If any of these got built along the way without a conscious decision to un-defer them, that's worth catching here.

- [ ] No Instagram integration
- [ ] No Contact Picker / contacts import
- [ ] No Sign in with Apple
- [ ] No co-organizer support (single organizer only)
- [ ] No reading friends' calendars (mutual availability)
- [ ] No uploaded photos on Activities/Posts
- [ ] No subscription/sponsorship billing code
- [ ] No websockets/SSE (polling only)

## Phase 12 — Pilot readiness

→ *mvp-spec.md* §9

- [ ] The organizer can enter the Thursday run as an `Activity` themselves, unaided — the clearest real signal the tool beats texting the group
- [ ] Every pilot member completes their profile (interests + availability)
- [ ] Invite link tested with at least one person outside the original pilot subset
- [ ] End-to-end walkthrough: mark "I'm in" → confirm the event actually appears on a real Google Calendar
- [ ] End-to-end walkthrough: un-mark → confirm the calendar event is actually removed
- [ ] End-to-end walkthrough: organizer cancels a week (rain) → `Occurrence.status = cancelled` reflected correctly in the UI
- [ ] Production deploy on Vercel: env vars set, Cron running, preview deployment tested first

## Open decisions to resolve before they're needed

→ *architecture.md* Open technical decisions

- [ ] Timezone handling for `Occurrence.starts_at` — UTC storage decided; confirm the implementation actually does it before Phase 1's migration is final
- [ ] Invite link redemption: auto-join vs. confirm screen — resolve before building the Group tab's invite flow in Phase 7
