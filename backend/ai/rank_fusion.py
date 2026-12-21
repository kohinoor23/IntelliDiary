import logging
from time import perf_counter

from backend.schema import Entry

logger = logging.getLogger(__name__)


def reciprocal_rank_fusion(
    rankings: list[list[tuple[Entry, float]]],
    k: int = 60,
    top_k: int = 5,
) -> list[tuple[Entry, float]]:
    """Combine ranked retrieval results using reciprocal rank fusion."""
    if k < 0:
        raise ValueError("The rank constant must be non-negative.")

    started = perf_counter()
    scores: dict[str, float] = {}
    entries: dict[str, Entry] = {}

    for ranking in rankings:
        seen = set()
        for rank, (entry, _) in enumerate(ranking, start=1):
            entry_id = entry.id
            if entry_id is None:
                raise ValueError("Ranked entries must have an ID.")
            if entry_id in seen:
                continue

            seen.add(entry_id)
            entries[entry_id] = entry
            scores[entry_id] = scores.get(entry_id, 0.0) + 1 / (k + rank)

    ranked_ids = sorted(scores, key=lambda entry_id: (-scores[entry_id], entry_id))
    results = [(entries[entry_id], scores[entry_id]) for entry_id in ranked_ids[:max(0, top_k)]]
    logger.info("RRF fusion took %.1f ms", (perf_counter() - started) * 1000)
    return results
