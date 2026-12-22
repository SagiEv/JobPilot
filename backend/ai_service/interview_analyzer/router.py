from fastapi import APIRouter, HTTPException
import logging
from .models import InterviewAnalysisRequest
from .service import analyze_interview_feedback_with_meta
from router.error_classifier import build_http_exception

logger = logging.getLogger(__name__)
router = APIRouter()

@router.post("/analyze-interviews")
async def analyze_interviews(payload: InterviewAnalysisRequest):
    
    try:
        report, meta = await analyze_interview_feedback_with_meta(payload)
        return {
            "success": True,
            "report": report,
            "meta": meta,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error analyzing interviews: {e}")
        raise build_http_exception(e, payload.provider, api_keys=payload.api_keys)
