from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from groq import Groq, RateLimitError

ROOT_DIR = Path(__file__).resolve().parent.parent
ACTIVE_CATEGORIES = ("place", "food", "movie", "song", "book")


def items_to_recall_records(
    items: list[dict[str, Any]],
    max_quotes: int = 3,
) -> list[dict[str, Any]]:
    """Convert store.list_items() rows into flattened records for DiaryRecallAgent."""
    records: list[dict[str, Any]] = []
    for item in items:
        category = item.get("category")
        if category not in ACTIVE_CATEGORIES:
            continue

        mentions = item.get("mentions") or []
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

        sub_tags = item.get("sub_tags")
        if not isinstance(sub_tags, list):
            sub_tags = []

        records.append(
            {
                "id": item.get("id"),
                "category": category,
                "name": item.get("name", ""),
                "canonical_name": item.get("canonical_name", ""),
                "liked_summary": item.get("liked_summary", ""),
                "sub_tags": sub_tags,
                "visit_count": len(mentions),
                "visit_dates": visit_dates,
                "latest_visit_date": visit_dates[-1] if visit_dates else None,
                "quotes": quotes,
            }
        )
    return records


class DiaryRecallAgent:
    def __init__(
        self,
        records: list[dict[str, Any]],
        model: str | None = None,
        max_context_records: int = 30,
    ) -> None:
        load_dotenv(ROOT_DIR / ".env")
        load_dotenv()

        self.records = records
        self.model = model or os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
        self.max_context_records = max_context_records
        self.client = Groq()

    def _filter_records(
        self,
        question: str,
        category: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> list[dict[str, Any]]:
        q_lower = question.lower()
        inferred_category = category
        if inferred_category is None:
            for cat in ACTIVE_CATEGORIES:
                if re.search(rf"\b{re.escape(cat)}s?\b", q_lower):
                    inferred_category = cat
                    break

        filtered = self.records
        if inferred_category:
            cat_matches = [r for r in filtered if r.get("category") == inferred_category]
            if cat_matches:
                filtered = cat_matches

        if start_date or end_date:
            date_matched: list[dict[str, Any]] = []
            for r in filtered:
                dates = r.get("visit_dates") or []
                matching_dates = [
                    d
                    for d in dates
                    if (not start_date or d >= start_date) and (not end_date or d <= end_date)
                ]
                if matching_dates:
                    date_matched.append(r)
            if date_matched:
                filtered = date_matched

        tokens = [
            tok
            for tok in re.findall(r"[a-z0-9]+", q_lower)
            if len(tok) > 2
            and tok
            not in {
                "what",
                "when",
                "where",
                "which",
                "how",
                "many",
                "times",
                "did",
                "like",
                "liked",
                "enjoy",
                "enjoyed",
                "have",
                "had",
                "been",
                "from",
                "with",
                "about",
                "places",
                "place",
                "foods",
                "food",
                "drink",
                "drinks",
                "movies",
                "movie",
                "songs",
                "song",
                "books",
                "book",
            }
        ]

        def score(rec: dict[str, Any]) -> int:
            haystack = " ".join(
                [
                    str(rec.get("name", "")),
                    str(rec.get("canonical_name", "")),
                    str(rec.get("liked_summary", "")),
                    " ".join(rec.get("sub_tags") or []),
                    " ".join(rec.get("visit_dates") or []),
                    str(rec.get("latest_visit_date") or ""),
                    " ".join(rec.get("quotes") or []),
                ]
            ).lower()
            return sum(1 for t in tokens if t in haystack)

        ranked = sorted(filtered, key=score, reverse=True)
        return ranked[: self.max_context_records]

    def answer(
        self,
        question: str,
        category: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> str:
        candidates = self._filter_records(
            question=question,
            category=category,
            start_date=start_date,
            end_date=end_date,
        )

        if not candidates:
            return "I couldn't find any logged diary entries matching that query."

        system_prompt = (
            "You are IntelliDiary's recall assistant. Answer the user's question ONLY using "
            "the provided diary records. Never guess, extrapolate, or invent visits, dates, "
            "counts, or quotes. Only treat a record as belonging to a category (such as 'place' "
            "or 'food') when its own 'category' field matches—do not infer a liked 'place' "
            "from another item's 'liked_summary', 'quotes', or 'sub_tags'. When mentioning an "
            "item, include its canonical_name, category, and visit_dates or latest_visit_date "
            "(when present). If the records do not contain enough information to answer "
            "directly, say so clearly and share only what is present."
        )

        payload = {
            "question": question,
            "records": candidates,
        }

        max_retries = 3
        for attempt in range(max_retries + 1):
            try:
                response = self.client.chat.completions.create(
                    model=self.model,
                    temperature=0.1,
                    max_completion_tokens=600,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
                    ],
                )
                content = response.choices[0].message.content
                return (content or "").strip()
            except RateLimitError:
                if attempt == max_retries:
                    raise
                time.sleep(2 * (2**attempt))

        return "Unable to generate a recall answer right now."