import logging
import os
from threading import Lock
from time import perf_counter

from backend.ai.document import document_text
from backend.schema import Entry

RERANKER_MODEL_NAME = "cross-encoder/ms-marco-MiniLM-L6-v2"
logger = logging.getLogger(__name__)

_model = None
_model_lock = Lock()


def get_reranker():
    """Load and reuse the cross-encoder model."""
    global _model
    with _model_lock:
        if _model is None:
            started = perf_counter()
            os.environ["HF_HUB_OFFLINE"] = "1"
            try:
                from sentence_transformers import CrossEncoder

                _model = CrossEncoder(RERANKER_MODEL_NAME, local_files_only=True)
            except Exception as exc:
                raise RuntimeError(
                    f"Could not load reranking model {RERANKER_MODEL_NAME} from the local Hugging Face cache. "
                    "Run python -m backend.provision_models with the same HF_HOME."
                ) from exc
            logger.info(
                "Initialized reranking model %s in %.1f ms",
                RERANKER_MODEL_NAME, (perf_counter() - started) * 1000,
            )
        return _model


def rerank_entries(
    query: str, candidates: list[tuple[Entry, float]]
) -> list[tuple[Entry, float]]:
    """Rank candidate entries by cross-encoder relevance to the query."""
    if not candidates:
        return []

    started = perf_counter()
    pairs = [(query, document_text(entry.title, entry.content)) for entry, _ in candidates]
    scores = get_reranker().predict(pairs)
    ranked = [(entry, float(score)) for (entry, _), score in zip(candidates, scores)]
    results = sorted(ranked, key=lambda result: result[1], reverse=True)
    logger.info("Cross-encoder reranking took %.1f ms", (perf_counter() - started) * 1000)
    return results
