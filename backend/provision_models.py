"""Download the retrieval models before starting IntelliDiary."""

import argparse
import os
from pathlib import Path

from dotenv import load_dotenv

from backend.ai.reranker import RERANKER_MODEL_NAME
from backend.ai.semantic_search import EMBEDDING_MODEL_NAME


def main() -> None:
    """Provision only the model files needed for inference."""
    load_dotenv()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hf-home", help="Persistent Hugging Face cache directory (overrides HF_HOME)")
    args = parser.parse_args()

    if args.hf_home:
        os.environ["HF_HOME"] = str(Path(args.hf_home).expanduser().resolve())
    # Enable downloads only in this provisioning process.
    os.environ["HF_HUB_OFFLINE"] = "0"
    os.environ["TRANSFORMERS_OFFLINE"] = "0"

    from sentence_transformers import CrossEncoder, SentenceTransformer
    from huggingface_hub.constants import HF_HOME

    print(f"Provisioning models in HF_HOME={HF_HOME}")
    SentenceTransformer(EMBEDDING_MODEL_NAME, local_files_only=False)
    print(f"Provisioned {EMBEDDING_MODEL_NAME}")
    CrossEncoder(RERANKER_MODEL_NAME, local_files_only=False)
    print(f"Provisioned {RERANKER_MODEL_NAME}")


if __name__ == "__main__":
    main()
