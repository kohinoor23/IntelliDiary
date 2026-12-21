"""Run with python -m backend.backfill_embeddings to refresh existing entries."""

from backend.service import backfill_entry_embeddings
from backend.store import DiaryStore


def main() -> None:
    """Backfill each user's embeddings in a separate transaction."""
    store = DiaryStore()
    with store._connect() as conn:
        users = conn.execute("SELECT id FROM users ORDER BY id").fetchall()
    count = sum(backfill_entry_embeddings(store, user["id"]) for user in users)
    print(f"Refreshed {count} entry embeddings.")


if __name__ == "__main__":
    main()
