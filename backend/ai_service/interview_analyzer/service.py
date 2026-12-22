import asyncio
import json
import logging
from router.llm_router import LLMRouter
from router.error_classifier import extract_llm_meta
from langchain_core.messages import HumanMessage, SystemMessage
from .models import InterviewAnalysisRequest

logger = logging.getLogger(__name__)


def _analyze_interview_feedback_sync(payload: InterviewAnalysisRequest) -> tuple[dict, dict]:
    llm = LLMRouter.get_model(
        provider=payload.provider,
        model=payload.model,
        api_keys=payload.api_keys,
        temperature=0.4,
        max_tokens=4096
    )

    interviews_text = json.dumps(payload.interviews_data, indent=2)

    system_prompt = """You are an expert career coach and psychological/technical evaluator. 
Your task is to analyze a candidate's past interview feedback to find recurring patterns, positive traits to keep doing, areas to improve, and overall trends/lack of knowledge.
Entries may include interview round `stage` (e.g., HR, Technical, Technical 2) and `decision` (`passed`, `failed`, or null/pending) — use these to compare strengths from passed rounds against recurring gaps in failed rounds.
You MUST return your answer ONLY as a valid JSON object with the following structure:
{
  "keep_report": ["point 1", "point 2"],
  "improve_report": ["point 1", "point 2"],
  "overall_trends": "A short paragraph summarizing the overall trend across these interviews."
}"""
    
    user_prompt = f"""Here is the interview data:
{interviews_text}

Analyze it and return the JSON."""

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content=user_prompt)
    ]
    
    response = llm.invoke(messages)
    
    # Clean response content to parse JSON
    raw_content = response.content
    if isinstance(raw_content, list):
        # Join text parts if it's a list of blocks
        content_str = "".join([part.get("text", "") for part in raw_content if isinstance(part, dict) and "text" in part])
    else:
        content_str = str(raw_content)

    content = content_str.strip()
    if content.startswith("```json"):
        content = content[7:]
    if content.endswith("```"):
        content = content[:-3]
    
    parsed_data = json.loads(content.strip())
    meta = extract_llm_meta(llm, payload.provider)
    return parsed_data, meta


async def analyze_interview_feedback_with_meta(payload: InterviewAnalysisRequest) -> tuple[dict, dict]:
    """Offload synchronous LLM invocation to a worker thread and return (report, ai_meta)."""
    return await asyncio.to_thread(_analyze_interview_feedback_sync, payload)


async def analyze_interview_feedback(payload: InterviewAnalysisRequest) -> dict:
    """Offload synchronous LLM invocation to a worker thread so Uvicorn's event loop stays responsive."""
    report, _ = await analyze_interview_feedback_with_meta(payload)
    return report
