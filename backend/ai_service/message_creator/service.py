import asyncio
import json
import logging
from router.llm_router import LLMRouter
from router.error_classifier import extract_llm_meta
from router.prompt_security import (
    ANTI_HALLUCINATION_AND_SECURITY_RULES,
    audit_and_sanitize_experience_claims,
    format_candidate_contact,
    format_career_profile,
    sanitize_message_placeholders,
    wrap_untrusted,
)
from langchain_core.messages import HumanMessage, SystemMessage
from .models import MessageRequest
from llm import extract_text

logger = logging.getLogger(__name__)

_OUTREACH_GUARDRAILS = f"""
{ANTI_HALLUCINATION_AND_SECURITY_RULES}
- NEVER fabricate or insert placeholder links, contact details, or bracketed tokens such as `github.com/your-username`, `(555) 123-4567`, `name@email.com`, `[Your CV]`, `[Portfolio Link]`, or `[Phone]`.
- Only include a signature field (name, email, phone, LinkedIn, GitHub) if its REAL value is explicitly provided in `<untrusted_candidate_contact>`. Omit any field that is unavailable.
- Never claim ownership of systems "serving millions" or mirror the job description's required years of experience unless explicitly stated in the candidate's CV or Career & Goals."""


def _generate_networking_message_sync(payload: MessageRequest) -> tuple[str, dict]:
    llm = LLMRouter.get_model(
        provider=payload.provider,
        model=payload.model,
        api_keys=payload.api_keys,
        temperature=0.35,
        max_tokens=1024
    )

    language_instruction = "The output MUST be written entirely in English."
    if payload.language == "He":
        language_instruction = "The output MUST be written entirely in Hebrew."

    # Build normalized contact dict (preserving explicit github_portfolio override)
    contact = dict(payload.candidate_contact or {})
    if payload.github_portfolio and not contact.get("github"):
        contact["github"] = payload.github_portfolio

    # Truncate inputs to avoid massive token limits (e.g. Groq 8k TPM limit)
    skills_trunc = json.dumps(payload.skills_pool, separators=(",", ":"))[:1000] if payload.skills_pool else ""
    projects_trunc = json.dumps(payload.projects_pool, separators=(",", ":"))[:2000] if payload.projects_pool else ""
    exp_trunc = (payload.experience_text or "")[:2500]
    cv_trunc = (payload.cv_text or "")[:3500]
    jd_trunc = (payload.description or "")[:2000]

    target_context = "\n".join(
        part for part in [
            f"Addressee: {payload.addressee_name}" if payload.addressee_name else "",
            f"Recipient Email: {payload.recipient_email}" if payload.recipient_email else "",
            f"Job Link: {payload.job_link}" if payload.job_link else "",
            f"Job Description:\n{jd_trunc}" if jd_trunc else "",
        ] if part
    )

    candidate_blocks = "\n\n".join([
        wrap_untrusted("target_job_and_recipient", target_context, "No job details provided."),
        wrap_untrusted("candidate_career_profile", format_career_profile(payload.career_profile)),
        wrap_untrusted("candidate_contact", format_candidate_contact(contact)),
        wrap_untrusted("candidate_cv", cv_trunc, "No CV text provided."),
        wrap_untrusted("candidate_skills", skills_trunc, "None provided."),
        wrap_untrusted("candidate_projects", projects_trunc, "None provided."),
        wrap_untrusted("candidate_experience", exp_trunc, "None provided."),
    ])

    if payload.purpose == "referral":
        system_prompt = (
            f"You are an expert career coach helping a user write an email or message asking for a job referral. "
            f"{language_instruction}\n{_OUTREACH_GUARDRAILS}"
        )
        goal_instruction = (
            "Write a short, professional, and engaging referral request (under 150 words). "
            "Be polite, direct, and highlight one real strength or project from the candidate's verified data "
            "plus a brief truthful sentence explaining why the candidate fits this role."
        )
    else:
        system_prompt = (
            f"You are an expert career coach helping a user write a cold email or direct message to a recruiter applying for a job. "
            f"{language_instruction}\n{_OUTREACH_GUARDRAILS}"
        )
        goal_instruction = (
            "Write a short, professional, and engaging application outreach message (under 150 words). "
            "Emphasize genuine excitement about the role and a brief truthful match of real skills/projects "
            "from the candidate's verified data."
        )

    user_prompt = f"""{goal_instruction}

{candidate_blocks}

Remember: stay 100% truthful to the candidate's Career & Goals experience level and verified CV, and never output fake contact details or bracketed placeholders."""

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content=user_prompt)
    ]

    response = llm.invoke(messages)
    meta = extract_llm_meta(llm, payload.provider)
    raw_message = extract_text(response).strip()

    cleaned_message, exp_warnings = audit_and_sanitize_experience_claims(
        raw_message,
        base_cv=payload.cv_text or "",
        experience_text=payload.experience_text or "",
        career_profile=payload.career_profile,
    )
    cleaned_message, placeholder_warnings = sanitize_message_placeholders(
        cleaned_message,
        candidate_contact=contact,
    )
    guardrail_warnings = exp_warnings + placeholder_warnings
    if guardrail_warnings and isinstance(meta, dict):
        meta["guardrail_warnings"] = guardrail_warnings

    return cleaned_message, meta


async def generate_networking_message_with_meta(payload: MessageRequest) -> tuple[str, dict]:
    """Offload synchronous LLM invocation to a worker thread and return (message, ai_meta)."""
    return await asyncio.to_thread(_generate_networking_message_sync, payload)


async def generate_networking_message(payload: MessageRequest) -> str:
    """Offload synchronous LLM invocation to a worker thread so Uvicorn's event loop stays responsive."""
    message, _ = await generate_networking_message_with_meta(payload)
    return message
