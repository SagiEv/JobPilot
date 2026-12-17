from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import logging

logger = logging.getLogger(__name__)
router = APIRouter()


# Lazy-load the model on first /embed request so startup does not block Uvicorn binding
class _LazySentenceTransformer:
    def __init__(self, model_name: str):
        self._model_name = model_name
        self._instance = None
        self._unavailable_reason: str | None = None

    def encode(self, *args, **kwargs):
        if self._unavailable_reason is not None:
            raise ImportError(self._unavailable_reason)
        if self._instance is None:
            try:
                from sentence_transformers import SentenceTransformer
                self._instance = SentenceTransformer(self._model_name)
            except ImportError as e:
                self._unavailable_reason = str(e)
                logger.warning(f"Embeddings disabled ({e}); backend will use keyword ranking fallback.")
                raise
        return self._instance.encode(*args, **kwargs)


model = _LazySentenceTransformer('all-MiniLM-L6-v2')


class EmbedRequest(BaseModel):
    text: str


class EmbedResponse(BaseModel):
    embedding: list[float]


@router.post("/embed", response_model=EmbedResponse)
def generate_embedding(request: EmbedRequest):
    if not model:
        raise HTTPException(status_code=500, detail="Embedding model not loaded")

    try:
        # Encode returns a numpy array, convert to list of floats
        vector = model.encode(request.text).tolist()
        return {"embedding": vector}
    except ImportError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.error(f"Embedding error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
