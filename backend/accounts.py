"""Account persistence shared by application signup and local tooling."""

import hashlib
import os

from psycopg import Connection
from psycopg.rows import DictRow


def normalize_display_name(value: object) -> str | None:
    """Return a trimmed display name, or None when the value is unusable."""
    if not isinstance(value, str):
        return None
    name = " ".join(value.split())
    return name[:80] or None


def google_display_name(userinfo: dict) -> str | None:
    """Prefer Google's given name, then the first word of the full profile name."""
    given_name = normalize_display_name(userinfo.get("given_name"))
    if given_name:
        return given_name
    full_name = normalize_display_name(userinfo.get("name"))
    return full_name.split(" ", 1)[0] if full_name else None


def hash_password(password: str) -> str:
    """Hash a password in the format used by password sign-in."""
    salt = os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000
    ).hex()
    return f"{salt}${digest}"


def register_user(
    conn: Connection[DictRow], email: str, password: str, display_name: str
) -> int | None:
    """Register a new account, returning None if the email is already registered."""
    row = conn.execute(
        """
        INSERT INTO users (email, password_hash, display_name) VALUES (%s, %s, %s)
        ON CONFLICT (email) DO NOTHING
        RETURNING id
        """,
        (email, hash_password(password), display_name),
    ).fetchone()
    return row["id"] if row is not None else None


def get_or_create_google_user(
    conn: Connection[DictRow],
    subject: str,
    email: str,
    *,
    allow_create: bool = True,
    display_name: str | None = None,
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
        if display_name:
            conn.execute(
                "UPDATE users SET display_name = %s WHERE id = %s",
                (display_name, row["id"]),
            )
        return row["id"], row["email"]

    if not allow_create:
        return None

    row = conn.execute(
        """
        INSERT INTO users (email, google_subject, email_verified, display_name)
        VALUES (%s, %s, TRUE, %s)
        ON CONFLICT DO NOTHING
        RETURNING id, email
        """,
        (email, subject, display_name),
    ).fetchone()
    if row is None:
        # A concurrent callback may have created this Google account first.
        row = conn.execute(lookup, (subject,)).fetchone()
        if row is not None and display_name:
            conn.execute(
                "UPDATE users SET display_name = %s WHERE id = %s",
                (display_name, row["id"]),
            )
    return (row["id"], row["email"]) if row is not None else None
