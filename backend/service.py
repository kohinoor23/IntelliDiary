from __future__ import annotations

import logging
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import date
from time import perf_counter
from types import EllipsisType
from typing import Any

import numpy as np
from psycopg import Connection
from psycopg.rows import DictRow

from backend.ai.extractor import DiaryExtractor
from backend.ai.document import DOCUMENT_VERSION, document_text
from backend.ai.generation_service import GenerationService
from backend.ai.keyword_search import KeywordSearch
from backend.ai.rank_fusion import reciprocal_rank_fusion
from backend.ai.reranker import rerank_entries
from backend.schema import Entry, EntryType, Message
from backend.ai.semantic_search import EMBEDDING_MODEL_NAME, get_semantic_search
from backend.store import EMBEDDING_DIMENSIONS, DiaryStore, EntryNotFoundError

logger = logging.getLogger(__name__)


class EntryEmbeddingError(RuntimeError):
    """Embedding generation or persistence failed."""


def _embed_text(text: str) -> np.ndarray:
    try:
        embedding = get_semantic_search().embed(text)
        if embedding.shape != (EMBEDDING_DIMENSIONS,) or not np.isclose(np.linalg.norm(embedding), 1.0):
            raise ValueError("Unexpected embedding dimensions or norm")
        return embedding
    except Exception as exc:
        logger.error("Entry embedding generation failed (%s)", type(exc).__name__)
        raise EntryEmbeddingError("Could not generate the entry embedding.") from None


def create_entry_for_user(
    store: DiaryStore, user_id: int, entry: Entry, *, connection: Connection[DictRow] | None = None
) -> Entry:
    """Create an entry and its retrieval embedding atomically."""
    embedding = _embed_text(document_text(entry.title, entry.content))
    with (nullcontext(connection) if connection is not None else store._connect()) as conn:
        entry_id = store.create_entry(user_id, entry, connection=conn)
        if not store.upsert_entry_embedding(user_id, entry_id, embedding, EMBEDDING_MODEL_NAME, connection=conn):
            raise EntryEmbeddingError("Could not store the entry embedding.")
        saved_entry = store.get_entry(user_id, entry_id, connection=conn)
        if saved_entry is None:
            raise EntryEmbeddingError("Could not retrieve the saved entry.")
        return saved_entry


def finalize_draft_for_user(store: DiaryStore, user_id: int, entry_id: str) -> Entry | None:
    """Finalize an owned draft and create its embedding in one transaction."""
    with store._connect() as conn:
        draft = store.get_draft(user_id, entry_id, connection=conn, for_update=True)
        if draft is None:
            return None
        embedding = _embed_text(document_text(draft.title, draft.content))
        if not store.finalize_draft(user_id, entry_id, connection=conn):
            return None
        if not store.upsert_entry_embedding(user_id, entry_id, embedding, EMBEDDING_MODEL_NAME, connection=conn):
            raise EntryEmbeddingError("Could not store the entry embedding.")
        return store.get_entry(user_id, entry_id, connection=conn)


def edit_entry_for_user(
    store: DiaryStore,
    user_id: int,
    entry_id: str,
    *,
    title: str | None = None,
    content: str | None = None,
    entry_type: EntryType | None = None,
    entry_date: date | None | EllipsisType = ...,
    area_ids: list[int] | None = None,
) -> Entry | None:
    """Edit an entry and refresh its embedding when its document changes."""
    with store._connect() as conn:
        # Serialize document comparison and vector replacement with other edits.
        entry = store.get_entry(user_id, entry_id, connection=conn, for_update=True)
        if entry is None:
            return None

        embedding = None
        new_title = entry.title if title is None else title
        new_content = entry.content if content is None else content
        if new_title != entry.title or new_content != entry.content:
            embedding = _embed_text(document_text(new_title, new_content))

        store.edit_entry(
            user_id, entry_id, title=title, content=content, entry_type=entry_type,
            entry_date=entry_date, area_ids=area_ids, connection=conn,
        )
        if embedding is not None and not store.upsert_entry_embedding(
            user_id, entry_id, embedding, EMBEDDING_MODEL_NAME, connection=conn,
        ):
            raise EntryEmbeddingError("Could not store the entry embedding.")
        return store.get_entry(user_id, entry_id, connection=conn)


def search_entries_for_user(
    store: DiaryStore, user_id: int, query: str, top_k: int = 5
) -> list[tuple[Entry, float]]:
    """Retrieve semantically similar entries using a normalized query embedding."""
    started = perf_counter()
    embedding = _embed_text(query)
    logger.info("Query embedding took %.1f ms", (perf_counter() - started) * 1000)
    started = perf_counter()
    results = store.search_similar_entries(user_id, embedding, EMBEDDING_MODEL_NAME, limit=top_k)
    logger.info("Semantic vector retrieval took %.1f ms", (perf_counter() - started) * 1000)
    return results


def backfill_entry_embeddings(store: DiaryStore, user_id: int) -> int:
    """Refresh missing or outdated embeddings for one user."""
    with store._connect() as conn:
        store.lock_keyword_index(user_id, conn)
        rows = conn.execute(
            """
            SELECT entry.id, entry.title, entry.content
            FROM entries AS entry
            LEFT JOIN entry_embeddings AS embedded ON embedded.entry_id = entry.id
            WHERE entry.user_id = %s AND entry.status = 'saved'
                AND (embedded.document_version IS DISTINCT FROM %s
                     OR embedded.model_name IS DISTINCT FROM %s)
            ORDER BY entry.id
            FOR UPDATE OF entry
            """,
            (user_id, DOCUMENT_VERSION, EMBEDDING_MODEL_NAME),
        ).fetchall()
        for row in rows:
            embedding = _embed_text(document_text(row["title"], row["content"]))
            if not store.upsert_entry_embedding(
                user_id, row["id"], embedding, EMBEDDING_MODEL_NAME, connection=conn
            ):
                raise EntryEmbeddingError("Could not store the entry embedding.")
        if rows:
            store.delete_keyword_index(user_id, connection=conn)
        return len(rows)


def keyword_search_entries_for_user(
    store: DiaryStore, user_id: int, query: str, top_k: int = 5
) -> list[tuple[Entry, float]]:
    """Retrieve relevant diary entries using the user's persisted BM25 index."""
    started = perf_counter()
    with store._connect() as conn:
        store.lock_keyword_index(user_id, conn)
        entries = store.list_entries(user_id, connection=conn)
        if not entries:
            store.delete_keyword_index(user_id, connection=conn)
            logger.info("BM25 retrieval took %.1f ms", (perf_counter() - started) * 1000)
            return []

        stored_index = store.get_keyword_index(user_id, connection=conn)
        search = KeywordSearch(entries, user_id, stored_index=stored_index)
        if not search.restored:
            store.upsert_keyword_index(
                user_id, search.fingerprint, search.serialize(), connection=conn
            )

    results = search.search_bm25(query, top_k)
    logger.info("BM25 retrieval took %.1f ms", (perf_counter() - started) * 1000)
    return results


def _retrieve_rankings(
    store: DiaryStore, user_id: int, query: str, candidate_k: int
) -> list[list[tuple[Entry, float]]]:
    """Retrieve the original keyword and semantic rankings."""
    keyword_results = keyword_search_entries_for_user(store, user_id, query, candidate_k)
    if not keyword_results and not store.has_entries(user_id):
        return [[], []]
    semantic_results = search_entries_for_user(store, user_id, query, candidate_k)
    return [keyword_results, semantic_results]


def rrf_search_entries_for_user(
    store: DiaryStore, user_id: int, query: str, top_k: int = 5, candidate_k: int = 50
) -> list[tuple[Entry, float]]:
    """Combine keyword and semantic retrieval using reciprocal rank fusion."""
    if top_k <= 0:
        return []

    rankings = _retrieve_rankings(store, user_id, query, max(top_k, candidate_k))
    return reciprocal_rank_fusion(rankings, k=60, top_k=top_k)


@dataclass
class HybridSearchMatch:
    """A reranked entry and its original retrieval scores."""

    entry: Entry
    relevance_score: float
    bm25_score: float | None
    similarity_score: float | None


def hybrid_search_entries_with_scores_for_user(
    store: DiaryStore, user_id: int, query: str, top_k: int = 5, candidate_k: int = 50
) -> list[HybridSearchMatch]:
    """Fuse and rerank candidates while retaining the original scores."""
    if top_k <= 0 or candidate_k <= 0:
        return []

    candidate_k = min(candidate_k, 50)
    rankings = _retrieve_rankings(store, user_id, query, candidate_k)
    keyword_results, semantic_results = rankings
    bm25_scores = {entry.id: score for entry, score in keyword_results}
    similarity_scores = {entry.id: score for entry, score in semantic_results}
    candidates = reciprocal_rank_fusion(rankings, k=60, top_k=candidate_k)

    return [
        HybridSearchMatch(entry, score, bm25_scores.get(entry.id), similarity_scores.get(entry.id))
        for entry, score in rerank_entries(query, candidates)[:top_k]
    ]


def hybrid_search_entries_for_user(
    store: DiaryStore, user_id: int, query: str, top_k: int = 5, candidate_k: int = 50
) -> list[tuple[Entry, float]]:
    """Fuse keyword and semantic candidates, then rerank the fused results."""
    matches = hybrid_search_entries_with_scores_for_user(store, user_id, query, top_k, candidate_k)
    return [(match.entry, match.relevance_score) for match in matches]


def send_message_for_user(
    store: DiaryStore, user_id: int, question: str, conversation_id: str | None = None
) -> tuple[str, str] | None:
    """Generate and persist a diary answer, returning the conversation ID and answer."""
    history: list[Message] = []
    if conversation_id is not None:
        if store.get_conversation(user_id, conversation_id) is None:
            return None
        history = store.list_messages(user_id, conversation_id)[-10:]

    previous_questions = [message.content for message in history if message.role == "user"][-2:]
    query = "\n".join([*previous_questions, question])
    matches = search_entries_for_user(store, user_id, query)
    answer = GenerationService().generate(question, matches, history=history)

    with store._connect() as conn:
        if conversation_id is None:
            conversation_id = store.create_conversation(user_id, question[:60], connection=conn)

        # Keep the conversation and both messages in a single transaction.
        if store.add_message(user_id, conversation_id, "user", question, connection=conn) is None:
            conn.rollback()
            return None
        if store.add_message(user_id, conversation_id, "assistant", answer, connection=conn) is None:
            conn.rollback()
            return None

    return conversation_id, answer


def extract_entry_for_user(
    store: DiaryStore,
    extractor: DiaryExtractor,
    user_id: int,
    entry_id: str,
    text: str,
    entry_date: str | None = None,
) -> dict[str, Any]:
    if store.get_entry(user_id, entry_id) is None:
        raise EntryNotFoundError("Entry not found.")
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
