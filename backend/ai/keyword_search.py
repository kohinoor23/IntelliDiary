import hashlib
import json
import logging
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

import bm25s
import numpy as np
from psycopg.rows import DictRow

from backend.schema import Entry
from backend.ai.document import DOCUMENT_VERSION, document_text

logger = logging.getLogger(__name__)


class KeywordSearch:
    """Retrieve diary entries using BM25 ranking."""

    def __init__(
        self, entries: list[Entry], user_id: int | None = None,
        *, stored_index: DictRow | None = None,
    ):
        """Load a compatible saved index or build one from the user's entries."""
        self.entries = sorted(entries, key=lambda entry: entry.id or "")
        self.retriever = bm25s.BM25()
        self.restored = False

        if user_id is None and entries:
            user_id = int(entries[0].user_id)
        if any(entry.user_id != str(user_id) for entry in entries):
            raise ValueError("All entries must belong to the same user.")

        # Bind the fingerprint to the owner, index format and ordered corpus.
        corpus = [(entry.id, entry.title, entry.content) for entry in self.entries]
        payload = ("bm25-lucene-v1", DOCUMENT_VERSION, bm25s.__version__, user_id, corpus)
        self.fingerprint = hashlib.sha256(json.dumps(payload).encode()).hexdigest()

        if not entries:
            return

        if stored_index is not None and stored_index["user_id"] != user_id:
            raise ValueError("The keyword index belongs to another user.")
        if stored_index is not None and stored_index["fingerprint"] == self.fingerprint:
            try:
                self.retriever = self._deserialize(stored_index["index_data"])
                self.restored = True
                return
            except Exception:
                logger.warning("Could not load the saved BM25 index for user %s. Rebuilding.", user_id)

        tokens = bm25s.tokenize(
            [document_text(entry.title, entry.content) for entry in self.entries], stopwords="en"
        )
        self.retriever.index(tokens)

    def serialize(self) -> bytes:
        """Save the BM25 index as a compressed archive."""
        with TemporaryDirectory() as directory:
            self.retriever.save(directory)
            buffer = BytesIO()
            with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
                for path in Path(directory).iterdir():
                    archive.write(path, arcname=path.name)
            return buffer.getvalue()

    def _deserialize(self, index_data: bytes) -> bm25s.BM25:
        """Restore and validate an archived BM25 index in memory."""
        files = (
            "data.csc.index.npy", "indices.csc.index.npy", "indptr.csc.index.npy",
            "vocab.index.json", "params.index.json",
        )
        with TemporaryDirectory() as directory:
            with ZipFile(BytesIO(index_data)) as archive:
                for name in files:
                    (Path(directory) / name).write_bytes(archive.read(name))
            retriever = bm25s.BM25.load(directory, mmap=False, allow_pickle=False)

        scores = retriever.scores
        data, indices, indptr = scores["data"], scores["indices"], scores["indptr"]
        if (
            retriever._original_version != bm25s.__version__
            or scores["num_docs"] != len(self.entries)
            or len(data) != len(indices)
            or len(indptr) == 0
            or any(
                token_id < 0 or token_id >= len(indptr) - 1
                for token, token_id in retriever.vocab_dict.items() if token
            )
            or indptr[0] != 0 or indptr[-1] != len(data)
            or np.any(np.diff(indptr) < 0)
            or np.any(indices < 0) or np.any(indices >= len(self.entries))
            or not np.all(np.isfinite(data))
        ):
            raise ValueError("Invalid BM25 index.")
        return retriever

    def search_bm25(self, query: str, k: int = 10) -> list[tuple[Entry, float]]:
        """Return diary entries ranked by BM25 score."""
        if not self.entries or k <= 0:
            return []

        query_tokens = bm25s.tokenize([query], stopwords="en")
        indices, scores = self.retriever.retrieve(query_tokens, k=min(k, len(self.entries)))
        return [
            (self.entries[i], float(score))
            for i, score in zip(indices[0], scores[0])
            if score > 0
        ]
