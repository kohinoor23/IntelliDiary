from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

load_dotenv(ROOT_DIR / ".env")

from extractor import DiaryExtractor
from recall import DiaryRecallAgent
from store import DiaryStore

ACTIVE_CATEGORIES = ("place", "food", "movie", "song", "book")


def _get_field(row: Any, key: str, default: Any = None) -> Any:
    if isinstance(row, dict):
        return row.get(key, default)
    return getattr(row, key, default)


def build_records_from_store(store: DiaryStore, max_quotes: int = 3) -> list[dict[str, Any]]:
    raw_items = store.list_items(user_id=1)
    records: list[dict[str, Any]] = []

    for row in raw_items:
        category = _get_field(row, "category")
        if category not in ACTIVE_CATEGORIES:
            continue

        mentions = _get_field(row, "mentions") or []
        visit_dates = sorted(
            {
                m.get("visit_date")
                for m in mentions
                if isinstance(m, dict) and m.get("visit_date")
            }
        )
        quotes = [
            m.get("quote")
            for m in mentions
            if isinstance(m, dict) and m.get("quote")
        ][-max_quotes:]

        sub_tags = _get_field(row, "sub_tags")
        if not isinstance(sub_tags, list):
            sub_tags = []

        records.append(
            {
                "id": _get_field(row, "id"),
                "category": category,
                "name": _get_field(row, "name", ""),
                "canonical_name": _get_field(row, "canonical_name", ""),
                "liked_summary": _get_field(row, "liked_summary", ""),
                "sub_tags": sub_tags,
                "visit_count": len(mentions),
                "visit_dates": visit_dates,
                "latest_visit_date": visit_dates[-1] if visit_dates else None,
                "quotes": quotes,
            }
        )

    return records


def main() -> None:
    extractor = DiaryExtractor()
    store = DiaryStore(":memory:")

    samples = [
        (
            "syn_001",
            "2026-11-10",
            "Went to Carnatic Cafe in GK2. Crisp masala dosa and strong filter kaapi.",
        ),
        (
            "syn_002",
            "2026-11-28",
            "Stuck in terrible traffic for 45 mins, which was annoying, but loved the cold brew at Subko.",
        ),
        (
            "syn_003",
            "2026-11-28",
            "Watched a dull movie tonight and hated the noisy theatre.",
        ),
    ]

    for idx, (entry_id, entry_date, text) in enumerate(samples):
        extracted = extractor.extract(entry_id=entry_id, text=text, entry_date=entry_date)
        store.save_extraction_result(user_id=1, result=extracted)
        if idx < len(samples) - 1:
            time.sleep(4.0)

    records = build_records_from_store(store)
    print(f"Loaded {len(records)} active records from store.")

    agent = DiaryRecallAgent(records=records)
    questions = [
        "What places did I like?",
        "What food or drink did I enjoy?",
        "When did I have cold brew?",
    ]

    for idx, question in enumerate(questions):
        print(f"\nQ: {question}")
        print(f"A: {agent.answer(question)}")
        if idx < len(questions) - 1:
            time.sleep(8.0)


if __name__ == "__main__":
    main()