"""Fixtures for testing the database privacy rules against a real Postgres.

Set TEST_DATABASE_URL to a Postgres server you can create databases on, for
example postgresql://postgres@localhost:5432/postgres. Each test run builds a
fresh database, loads a small stand-in for Supabase's auth schema, applies every
migration in supabase/migrations, and drops the database at the end.
Without TEST_DATABASE_URL these tests are skipped.
"""

import os
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

psycopg = pytest.importorskip("psycopg")
from psycopg import sql  # noqa: E402
from psycopg.conninfo import conninfo_to_dict, make_conninfo  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
STUB = Path(__file__).with_name("supabase_stub.sql")
MIGRATIONS = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))


@pytest.fixture(scope="session")
def database_url():
    admin_url = os.environ.get("TEST_DATABASE_URL")
    if not admin_url:
        pytest.skip("TEST_DATABASE_URL is not set")

    name = f"runitback_test_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(admin_url, autocommit=True) as admin:
        admin.execute(sql.SQL("create database {}").format(sql.Identifier(name)))

    url = make_conninfo(**{**conninfo_to_dict(admin_url), "dbname": name})
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(STUB.read_text())
        for migration in MIGRATIONS:
            conn.execute(migration.read_text())

    yield url

    with psycopg.connect(admin_url, autocommit=True) as admin:
        admin.execute(sql.SQL("drop database {} with (force)").format(sql.Identifier(name)))


class Db:
    """One test's connection. Everything is rolled back when the test ends."""

    def __init__(self, conn):
        self.conn = conn

    def admin(self):
        """Act as the database owner, like a migration or background job."""
        self.conn.execute("reset role")
        self.conn.execute("select set_config('request.jwt.claim.sub', '', true)")

    def as_user(self, user_id):
        """Act as a signed-in person, the way Supabase runs browser and API queries."""
        self.conn.execute("set local role authenticated")
        self.conn.execute("select set_config('request.jwt.claim.sub', %s, true)", (str(user_id),))

    def as_anon(self):
        self.conn.execute("set local role anon")
        self.conn.execute("select set_config('request.jwt.claim.sub', '', true)")

    def rows(self, query, params=None):
        return self.conn.execute(query, params).fetchall()

    def one(self, query, params=None):
        return self.conn.execute(query, params).fetchone()

    # Setup helpers. All run as the owner and leave the connection as the owner.

    def make_person(self, first_name):
        self.admin()
        person = uuid.uuid4()
        self.conn.execute("insert into auth.users (id) values (%s)", (person,))
        self.conn.execute(
            "insert into public.profiles (id, first_name, is_18_plus) values (%s, %s, true)",
            (person, first_name),
        )
        return person

    def make_group(self, organizer, name="Prospect Park Run Club"):
        self.admin()
        return self.one(
            "insert into public.groups (name, created_by) values (%s, %s)"
            " returning id, invite_slug",
            (name, organizer),
        )

    def make_event(self, group_id, starts_at=None, title="Sunday 8am run"):
        self.admin()
        starts_at = starts_at or datetime.now(UTC)
        return self.one(
            "insert into public.events (group_id, title, starts_at) values (%s, %s, %s)"
            " returning id, qr_token",
            (group_id, title, starts_at),
        )

    def check_in(self, person, qr_token):
        self.as_user(person)
        result = self.rows("select * from public.check_in(%s)", (qr_token,))
        self.admin()
        return result


@pytest.fixture
def db(database_url):
    with psycopg.connect(database_url) as conn:
        yield Db(conn)
        conn.rollback()


@pytest.fixture
def hours():
    return lambda n: datetime.now(UTC) + timedelta(hours=n)
