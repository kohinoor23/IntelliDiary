DOCUMENT_VERSION = "title-content-v1"


def document_text(title: str, content: str) -> str:
    """Return the shared retrieval representation of a diary entry."""
    return title + "\n\n" + content
