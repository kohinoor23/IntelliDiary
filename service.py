from __future__ import annotations

from typing import Any

from extractor import DiaryExtractor
from recall import DiaryRecallAgent
from schema import Category
from store import DiaryStore


def items_to_recall_records(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for item in items:
        mentions = item.get("mentions") or []
        visit_dates = sorted({m["visit_date"] for m in mentions if m.get("visit_date")})
        quotes = [m["quote"] for m in mentions if m.get("quote")]
        records.append(
            {
                "id": item.get("id"),
                "category": item.get("category"),
                "name": item.get("name"),
                "canonical_name": item.get("canonical_name"),
                "liked_summary": item.get("liked_summary", ""),
                "sub_tags": item.get("sub_tags") or [],
                "visit_count": len(mentions),
                "visit_dates": visit_dates,
                "latest_visit_date": visit_dates[-1] if visit_dates else None,
                "quotes": quotes,
            }
        )
    return records


def extract_entry_for_user(
    store: DiaryStore,
    extractor: DiaryExtractor,
    user_id: int,
    entry_id: str,
    text: str,
    entry_date: str | None = None,
) -> dict[str, Any]:
    existing_items = store.list_items(user_id=user_id)
    existing_names = [i["canonical_name"] for i in existing_items if i.get("canonical_name")]

    result = extractor.extract(
        entry_id=entry_id,
        text=text,
        entry_date=entry_date,
        existing_candidates=existing_names or None,
    )
    persistence = store.save_extraction_result(user_id=user_id, result=result)
    return {
        "extracted": result.model_dump(mode="json"),
        "persistence": persistence,
    }


def recall_for_user(
    store: DiaryStore,
    user_id: int,
    question: str,
    category: Category | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> str:
    items = store.list_items(user_id=user_id)
    records = items_to_recall_records(items)
    agent = DiaryRecallAgent(records=records)
    return agent.answer(
        question=question,
        category=category,
        start_date=start_date,
        end_date=end_date,
    )