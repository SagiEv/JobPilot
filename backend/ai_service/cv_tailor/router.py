import json
import logging
import queue
import threading
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from .models import TailorRequest
from .graph import build_graph
from .agents.single_shot_tailor import single_shot_tailor_node
from .agents.focus_instructions import normalize_focus
from .agents.ats_utils import normalize_score_100
from router.progress_events import set_progress_emitter, reset_progress_emitter

logger = logging.getLogger(__name__)
router = APIRouter()


def _execute_tailor(payload: TailorRequest) -> dict:
    if (payload.pipeline_mode or "standard").lower() == "fast":
        logger.info(
            f"Starting Single-Shot AI tailoring pipeline (Fast Mode, focus={normalize_focus(payload.mode)}, provider={payload.provider})..."
        )
        return single_shot_tailor_node(payload, payload.api_keys, payload.provider, payload.model)

    graph = build_graph(payload.api_keys, payload.provider, payload.model)

    initial_state = {
        "job_description_raw": payload.job_description,
        "base_cv": payload.base_cv,
        "cv_data": payload.cv_data,
        "skills_pool": payload.skills_pool,
        "projects_pool": payload.projects_pool,
        "experience_text": payload.experience_text,
        "tailor_focus": normalize_focus(payload.mode),
        "ats_retry_count": 0,
    }

    logger.info(f"Starting Deep AI tailoring pipeline (focus={initial_state['tailor_focus']}, provider={payload.provider})...")
    result_state = graph.invoke(initial_state)

    logger.info("Pipeline complete.")
    report = dict(result_state.get("tailoring_report", {}) or {})
    provider_used = report.get("provider_used")
    if isinstance(provider_used, str) and provider_used:
        report["requested_provider"] = payload.provider
        report["fallback_used"] = provider_used.lower() != (payload.provider or "").lower()

    overall_raw = report.get("original_score", result_state.get("cv_score", {}).get("overall_score", 0))
    projected_raw = result_state.get("projected_score", report.get("projected_score", 0))
    return {
        "success": True,
        "tailored_cv": result_state.get("tailored_cv_markdown", ""),
        "overall_score": normalize_score_100(overall_raw, default=0),
        "projected_score": normalize_score_100(projected_raw, default=0),
        "tailoring_report": report,
    }


@router.post("/tailor")
def tailor_cv(payload: TailorRequest):
    if not payload.job_description:
        raise HTTPException(status_code=400, detail="Missing job_description")

    try:
        return _execute_tailor(payload)
    except HTTPException as he:
        raise he
    except Exception as e:
        logger.error(f"Error in pipeline: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/tailor/stream")
def tailor_cv_stream(payload: TailorRequest):
    """Streaming NDJSON endpoint emitting live stage + fallback events with zero LLM overhead."""
    if not payload.job_description:
        raise HTTPException(status_code=400, detail="Missing job_description")

    event_queue: queue.Queue = queue.Queue()

    def _worker():
        token = set_progress_emitter(event_queue.put_nowait)
        try:
            result = _execute_tailor(payload)
            event_queue.put_nowait({"type": "complete", "data": result})
        except HTTPException as he:
            event_queue.put_nowait({"type": "error", "status_code": he.status_code, "detail": he.detail})
        except Exception as e:
            logger.error(f"Error in streaming pipeline: {e}")
            event_queue.put_nowait({"type": "error", "status_code": 500, "detail": str(e)})
        finally:
            reset_progress_emitter(token)
            event_queue.put_nowait(None)

    threading.Thread(target=_worker, daemon=True).start()

    def _event_generator():
        while True:
            item = event_queue.get()
            if item is None:
                break
            yield json.dumps(item, separators=(",", ":")) + "\n"

    return StreamingResponse(_event_generator(), media_type="application/x-ndjson")
