# Run It Back

Turn the people you meet at a run club into a crew that keeps hanging out: check in by QR code, see who was there, connect when it's mutual, and plan the next hangout at a time that works for everyone.

- Product spec: https://claude.ai/artifact/17exgVM4pCfxDWa8zjVQ5p
- Architecture: https://claude.ai/artifact/JKi6rgDALwPzFsfvFRi7Rt

## Stack

| Part | Choice |
| --- | --- |
| Web server | FastAPI (Python 3.12+) |
| Pages | Jinja2 templates rendered on the server, HTMX for small interactive bits |
| Database, sign-in, photos | Supabase (Postgres with row-level security, Auth, Storage) |
| Hosting | US East, next to the Supabase project (decided in the deploy PR) |

## Run it on your computer

You need Python 3.12 or newer. In VS Code, open the `run-it-back` folder (File > Open Folder), then open a terminal (Terminal > New Terminal) and run:

```bash
python3 -m venv .venv
source .venv/bin/activate        # on Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```

Open http://localhost:8000. The `--reload` flag restarts the server whenever you save a file.

### Demo mode (no Supabase needed)

Until a Supabase project is set up, the app runs on a **mock database** that lives in memory. A yellow banner says so on every page. Sign-in codes appear on screen instead of by email, Google sign-in is hidden, and everything resets when the server restarts.

To switch to Supabase later, copy `.env.example` to `.env` and fill in the Supabase keys. The app notices and uses Supabase from the next restart. `DATA_BACKEND=mock` in `.env` forces demo mode even with keys set.

The mock is for clicking around. The privacy rules (who can see whom) are enforced by the real database and tested in `tests/db`, so they aren't copied into the mock.

VS Code will suggest the Python and Ruff extensions the first time you open the folder. Install them, and when it asks which Python to use, pick the one in `.venv`.

## Tests and linting

```bash
pytest              # run the tests
ruff check .        # find problems
ruff format .       # tidy formatting
```

The same three checks run on GitHub for every pull request that touches this folder.

## Layout

```
app/
  main.py             FastAPI app and routes
  config.py           settings from environment variables / .env
  auth.py             who is signed in: sign-in cookies and refresh
  backends/           where data lives: supabase.py (real) and mock.py (in memory)
  routes/             pages grouped by feature (sign-in, profile, groups, check-in)
  qr.py               QR codes as inline SVG
  supabase_client.py  Supabase clients (signed-out, per-user, and server-only)
  templates/          Jinja2 HTML pages
  static/             CSS, and htmx in static/vendor (served locally, no CDN)
supabase/migrations/   database schema and privacy rules (SQL)
tests/                pytest tests (tests/db checks the privacy rules)
```

## Database

The database schema lives in `supabase/migrations/`, one SQL file per change, applied in name order. Every table has row-level security, so the privacy rules from the spec (only attendees see an event's attendee list, blocks hide people both ways, no public directory) hold no matter which page asks.

To apply the migrations to your Supabase project, either paste each file into the Supabase dashboard's SQL Editor in order, or use the [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase link` once, then `supabase db push`.

### Testing the privacy rules

`tests/db/` signs in as different people against a real Postgres and checks what each one can see. These tests need a Postgres server and are skipped without one:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres pytest tests/db
```

`tests/db/test_supabase_backend_rest.py` also runs the app's Supabase code against that database through [PostgREST](https://github.com/PostgREST/postgrest/releases), the API layer Supabase itself uses. Download the binary and set `POSTGREST_BIN=/path/to/postgrest` to include it.

GitHub runs all of these on every pull request with a throwaway Postgres and PostgREST.

## Sign-in setup (Supabase dashboard)

Sign-in is a 6-digit code by email, or Google. Three settings in Supabase make it work:

1. **Authentication → URL Configuration:** set **Site URL** to `http://localhost:8000` for now, and add `http://localhost:8000/auth/callback` under **Redirect URLs**. Add the real domain's `/auth/callback` once the app is deployed.
2. **Authentication → Emails → Magic Link** template: replace the link with the code, for example `<p>Your Run It Back code is <strong>{{ .Token }}</strong></p>`. This makes the email show a code people type in, instead of a link that sends them to their mail app.
3. **Authentication → Sign In / Providers → Google:** needs a Google Cloud OAuth client. Until it's set up, the Google button shows an error and email codes still work.
