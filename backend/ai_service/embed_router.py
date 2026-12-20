import logging
import os
import threading
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter()

DEFAULT_EMBED_MODEL = "sentence-transformers/all-MiniLM-L6-v2"


def _is_embeddings_enabled() -> bool:
    return os.environ.get("ENABLE_LOCAL_EMBEDDINGS", "true").strip().lower() not in (
        "0",
        "false",
        "no",
        "off",
    )


def _get_embed_threads() -> int:
    try:
        return max(1, int(os.environ.get("EMBED_THREADS", "1")))
    except ValueError:
        return 1


# Lazy-load ONNX Runtime embedder (fastembed) on first /embed request so startup
# does not block Uvicorn binding and RAM stays ~60-100 MiB instead of ~400 MiB (PyTorch).
class _LazyOnnxEmbedder:
    def __init__(self, model_name: str):
        self._model_name = model_name
        self._instance = None
        self._unavailable_reason: str | None = None
        self._lock = threading.Lock()

    def encode(self, text: str):
        if not _is_embeddings_enabled():
            raise ImportError("Local embeddings disabled via ENABLE_LOCAL_EMBEDDINGS=false")
        if self._unavailable_reason is not None:
            raise ImportError(self._unavailable_reason)

        # Serialize model init + ONNX inference to avoid saturating 1/8 OCPU bursts
        with self._lock:
            if self._unavailable_reason is not None:
                raise ImportError(self._unavailable_reason)
            if self._instance is None:
                try:
                    from fastembed import TextEmbedding

                    threads = _get_embed_threads()
                    self._instance = TextEmbedding(
                        model_name=self._model_name,
                        threads=threads,
                    )
                    logger.info(
                        f"Loaded ONNX embedding model '{self._model_name}' (threads={threads})"
                    )
                except ImportError as e:
                    self._unavailable_reason = str(e)
                    logger.warning(
                        f"ONNX embeddings unavailable ({e}); backend will use keyword ranking fallback."
                    )
                    raise

            embeddings = list(self._instance.embed([text]))
            if not embeddings:
                raise RuntimeError("Embedding model returned empty output")
            return embeddings[0]


model = _LazyOnnxEmbedder(DEFAULT_EMBED_MODEL)


class EmbedRequest(BaseModel):
    text: str


class EmbedResponse(BaseModel):
    embedding: list[float]


@router.post("/embed", response_model=EmbedResponse)
def generate_embedding(request: EmbedRequest):
    if not model:
        raise HTTPException(status_code=500, detail="Embedding model not loaded")

    try:
        vector = model.encode(request.text)
        return {"embedding": vector.tolist() if hasattr(vector, "tolist") else list(vector)}
    except ImportError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.error(f"Embedding error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
