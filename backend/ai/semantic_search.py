import logging
import os
from threading import Lock
from time import perf_counter

EMBEDDING_MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
logger = logging.getLogger(__name__)


class SemanticSearch:
    """Generate normalized embeddings with a locally cached model."""

    def __init__(self, model_name=EMBEDDING_MODEL_NAME):
        """Load the embedding model from the persistent local cache."""
        started = perf_counter()
        os.environ["HF_HUB_OFFLINE"] = "1"
        self.model_name = model_name
        try:
            from huggingface_hub import hf_hub_download
            from sentence_transformers import SentenceTransformer

            # Require the saved Sentence Transformer architecture instead of its fallback.
            if model_name == EMBEDDING_MODEL_NAME:
                hf_hub_download(
                    model_name, "modules.json", local_files_only=True,
                    cache_dir=os.getenv("SENTENCE_TRANSFORMERS_HOME"),
                )
            self.model = SentenceTransformer(model_name, local_files_only=True)
        except Exception as exc:
            raise RuntimeError(
                f"Could not load embedding model {model_name} from the local Hugging Face cache. "
                "Run python -m backend.provision_models with the same HF_HOME."
            ) from exc
        logger.info("Initialized embedding model %s in %.1f ms", model_name, (perf_counter() - started) * 1000)

    def embed(self, text):
        """Embed a single document or query."""
        return self.model.encode(
            text,
            normalize_embeddings=True
        )

    def embed_batch(self, texts):
        """Embed a batch of documents."""
        return self.model.encode(
            texts,
            normalize_embeddings=True
        )


_engine: SemanticSearch | None = None
_engine_lock = Lock()


def get_semantic_search() -> SemanticSearch:
    """Return the single embedding model instance for this process."""
    global _engine
    with _engine_lock:
        if _engine is None:
            _engine = SemanticSearch()
        return _engine
