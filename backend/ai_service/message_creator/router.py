from fastapi import APIRouter, HTTPException
import logging
from .models import MessageRequest
from .service import generate_networking_message_with_meta
from router.error_classifier import build_http_exception

logger = logging.getLogger(__name__)
router = APIRouter()

@router.post("/generate-message")
async def generate_message(payload: MessageRequest):
    
    try:
        message, meta = await generate_networking_message_with_meta(payload)
        return {
            "success": True,
            "message": message,
            "meta": meta,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating message: {e}")
        raise build_http_exception(e, payload.provider, api_keys=payload.api_keys)
