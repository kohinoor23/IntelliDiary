from __future__ import annotations

import argparse
import json
import re
import time
from pathlib import Path
from typing import Any

from extractor import DiaryExtractor

DEFAULT_EVAL_PATH = Path("eval_set.jsonl")
DEFAULT_REPORT_PATH = Path("traces/eval_report.json")
DEFAULT_EVAL_TRACE_PATH = Path("traces/eval_extractions.jsonl")


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def load_eval_set(path: Path = DEFAULT_EVAL_PATH) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line_num, line in enumerate(f, start=1):
            stripped = line.strip()
            if not stripped:
                continue
            try:
                rows.append(json.loads(stripped))
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSON on line {line_num} of {path}: {exc}") from exc
    return rows


def evaluate(
    eval_path: Path = DEFAULT_EVAL_PATH,
    report_path: Path = DEFAULT_REPORT_PATH,
    trace_path: Path = DEFAULT_EVAL_TRACE_PATH,
    limit: int | None = None,
    sleep_seconds: float = 1.5,
) -> dict[str, Any]:
    extractor = DiaryExtractor(trace_path=trace_path)
    dataset = load_eval_set(eval_path)
    if limit is not None:
        dataset = dataset[:limit]

    tp = 0
    fp = 0
    fn = 0

    negative_total = 0
    negative_exact = 0

    canonical_matched = 0
    category_correct_on_match = 0

    review_cases_total = 0
    review_cases_flagged = 0

    failures: list[dict[str, Any]] = []
    api_errors: list[dict[str, Any]] = []

    trace_path.parent.mkdir(parents=True, exist_ok=True)
    trace_path.write_text("", encoding="utf-8")

    for idx, row in enumerate(dataset):
        entry_id = row["entry_id"]
        entry_date = row.get("entry_date")
        text = row["text"]
        expected = row.get("expected_items", [])

        print(f"[{idx + 1}/{len(dataset)}] {entry_id}", flush=True)
        try:
            result = extractor.extract(entry_id=entry_id, text=text, entry_date=entry_date)
        except Exception as exc:
            message = str(exc)
            print(f"ERROR {entry_id}: {type(exc).__name__}: {message}", flush=True)
            api_errors.append(
                {
                    "entry_id": entry_id,
                    "text": text,
                    "error_type": type(exc).__name__,
                    "message": message,
                }
            )
            if sleep_seconds > 0 and idx < len(dataset) - 1:
                time.sleep(sleep_seconds)
            continue

        pred_items = [
            {
                "category": item.category,
                "canonical_name": _norm(item.canonical_name),
                "needs_review": item.needs_review,
            }
            for item in result.items
        ]
        exp_items = [
            {
                "category": item["category"],
                "canonical_name": _norm(item["canonical_name"]),
                "needs_review": bool(item.get("needs_review", False)),
            }
            for item in expected
        ]

        exp_pairs = {(x["category"], x["canonical_name"]) for x in exp_items}
        pred_pairs = {(x["category"], x["canonical_name"]) for x in pred_items}

        entry_tp = len(exp_pairs & pred_pairs)
        entry_fp = len(pred_pairs - exp_pairs)
        entry_fn = len(exp_pairs - pred_pairs)

        tp += entry_tp
        fp += entry_fp
        fn += entry_fn

        if len(exp_items) == 0:
            negative_total += 1
            if len(pred_items) == 0:
                negative_exact += 1

        exp_by_name = {x["canonical_name"]: x for x in exp_items}
        pred_by_name = {x["canonical_name"]: x for x in pred_items}
        for cname in exp_by_name.keys() & pred_by_name.keys():
            canonical_matched += 1
            if exp_by_name[cname]["category"] == pred_by_name[cname]["category"]:
                category_correct_on_match += 1

        for cname, exp_item in exp_by_name.items():
            if exp_item["needs_review"]:
                review_cases_total += 1
                if cname in pred_by_name and pred_by_name[cname]["needs_review"]:
                    review_cases_flagged += 1

        if entry_fp or entry_fn:
            failures.append(
                {
                    "entry_id": entry_id,
                    "text": text,
                    "expected": exp_items,
                    "predicted": pred_items,
                }
            )

        if sleep_seconds > 0 and idx < len(dataset) - 1:
            time.sleep(sleep_seconds)

    precision = tp / (tp + fp) if (tp + fp) > 0 else 1.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 1.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    report = {
        "total_entries": len(dataset),
        "scored_entries": len(dataset) - len(api_errors),
        "model": extractor.model,
        "api_errors": api_errors,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "negative_entry_accuracy": round(negative_exact / negative_total, 4) if negative_total else None,
        "category_accuracy_on_canonical_match": (
            round(category_correct_on_match / canonical_matched, 4) if canonical_matched else None
        ),
        "needs_review_recall": (
            round(review_cases_flagged / review_cases_total, 4) if review_cases_total else None
        ),
        "failures": failures,
    }

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    return report


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run IntelliDiary extraction evaluation.")
    parser.add_argument("--eval-path", type=Path, default=DEFAULT_EVAL_PATH)
    parser.add_argument("--report-path", type=Path, default=DEFAULT_REPORT_PATH)
    parser.add_argument("--trace-path", type=Path, default=DEFAULT_EVAL_TRACE_PATH)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--sleep", type=float, default=1.5, help="Seconds to pause between entries.")
    return parser.parse_args()


if __name__ == "__main__":
    args = _parse_args()
    summary = evaluate(
        eval_path=args.eval_path,
        report_path=args.report_path,
        trace_path=args.trace_path,
        limit=args.limit,
        sleep_seconds=args.sleep,
    )
    printable = {k: v for k, v in summary.items() if k not in {"failures", "api_errors"}}
    print("Metrics:", json.dumps(printable, indent=2))
    print(f"Entries with mismatches: {len(summary['failures'])} (details in {args.report_path})")
    if summary["api_errors"]:
        ids = ", ".join(err["entry_id"] for err in summary["api_errors"])
        print(f"API errors (excluded from metrics): {len(summary['api_errors'])} [{ids}]")