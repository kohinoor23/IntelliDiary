"""Account persistence shared by application signup and local tooling."""

import hashlib
import os

from psycopg import Connection
from psycopg.rows import DictRow


def normalize_name(value: object) -> str | None:
    """Return a trimmed name, or None when the value is unusable."""
    if not isinstance(value, str):
        return None
    name = " ".join(value.split())
    return name[:80] or None


def google_names(userinfo: dict) -> tuple[str | None, str | None]:
    """Read Google's given and family names, falling back to the full name."""
    first_name = normalize_name(userinfo.get("given_name"))
    last_name = normalize_name(userinfo.get("family_name"))
    full_name = normalize_name(userinfo.get("name"))
    if not first_name and full_name:
        first_name, _, remaining = full_name.partition(" ")
        last_name = last_name or normalize_name(remaining)
    return first_name, last_name


def hash_password(password: str) -> str:
    """Hash a password in the format used by password signin."""
    salt = os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000
    ).hex()
    return f"{salt}${digest}"


def register_user(
    conn: Connection[DictRow], email: str, password: str, first_name: str, last_name: str
) -> int | None:
    """Register a new account, returning None if the email is already registered."""
    row = conn.execute(
        """
        INSERT INTO users (email, password_hash, first_name, last_name) VALUES (%s, %s, %s, %s)
        ON CONFLICT (email) DO NOTHING
        RETURNING id
        """,
        (email, hash_password(password), first_name, last_name),
    ).fetchone()
    return row["id"] if row is not None else None


def get_or_create_google_user(
    conn: Connection[DictRow],
    subject: str,
    email: str,
    *,
    allow_create: bool = True,
    trusted_email: bool = False,
    first_name: str | None = None,
    last_name: str | None = None,
) -> tuple[int, str] | None:
    """Resolve a Google subject or create an account when permitted."""
    conn.execute(
        """
        UPDATE users SET email_verified = TRUE
        WHERE google_subject = %s AND email = %s AND NOT email_verified
        """,
        (subject, email),
    )
    lookup = "SELECT id, email FROM users WHERE google_subject = %s AND email_verified"
    row = conn.execute(lookup, (subject,)).fetchone()
    if row is not None:
        if first_name or last_name:
            conn.execute(
                "UPDATE users SET first_name = COALESCE(%s, first_name), last_name = COALESCE(%s, last_name) WHERE id = %s",
                (first_name, last_name, row["id"]),
            )
        return row["id"], row["email"]

    if trusted_email:
        row = conn.execute(
            """
            UPDATE users SET google_subject = %s
            WHERE email = %s AND email_verified AND password_hash IS NOT NULL
                AND google_subject IS NULL
            RETURNING id, email
            """,
            (subject, email),
        ).fetchone()
        if row is not None:
            return row["id"], row["email"]

    if not allow_create:
        return None

    row = conn.execute(
        """
        INSERT INTO users (email, google_subject, email_verified, first_name, last_name)
        VALUES (%s, %s, TRUE, %s, %s)
        ON CONFLICT DO NOTHING
        RETURNING id, email
        """,
        (email, subject, first_name, last_name),
    ).fetchone()
    if row is None:
        # A concurrent callback may have created this Google account first.
        row = conn.execute(lookup, (subject,)).fetchone()
        if row is not None and (first_name or last_name):
            conn.execute(
                "UPDATE users SET first_name = COALESCE(%s, first_name), last_name = COALESCE(%s, last_name) WHERE id = %s",
                (first_name, last_name, row["id"]),
            )
    return (row["id"], row["email"]) if row is not None else None
