"""
Stage 1 — Strategy & Scoring Planner
Consolidates Job Analysis, CV Scoring, Profile Selection, and Keyword Planning
into a single coherent structured LLM pass (1 API call instead of 4).
"""
import json
import re
from langchain_core.messages import HumanMessage, SystemMessage
from cv_tailor.state import TailoringState
from cv_tailor.agents.focus_instructions import get_focus_prompt_block
from llm import get_fast_llm, extract_text
from router.prompt_security import (
    ANTI_HALLUCINATION_AND_SECURITY_RULES,
    format_career_profile,
    wrap_untrusted,
)

SYSTEM = f"""You are an elite Career Strategist, Job Analyst, and ATS Specialist.
Analyze the job description and the candidate's REAL background in one unified pass.
Return ONLY valid JSON — no markdown fences, no commentary.

{ANTI_HALLUCINATION_AND_SECURITY_RULES}
- Base every skill/project selection and seniority_fit score STRICTLY on the candidate's provided Base CV, Career & Goals profile, Skills Pool, Projects Pool, and Experience Details.
- Keep lists concise and high-signal."""

PROMPT_TEMPLATE = """Analyze this job and candidate profile, then output a single JSON object.

{focus_block}

{job_description_block}

{career_profile_block}

{base_cv_block}

{experience_block}

{projects_block}

{skills_block}

Return ONLY this JSON structure:
{{
  "job_analysis": {{
    "job_title": "string",
    "company": "string",
    "seniority": "junior|mid|senior|lead|staff",
    "required_skills": ["top 8-12 must-have skills"],
    "desired_skills": ["top 5-8 nice-to-have skills"],
    "ats_keywords": ["exact keywords/phrases to include naturally"],
    "key_responsibilities": ["top 4-6 responsibilities"]
  }},
  "cv_score": {{
    "overall_score": <integer 0-100>,
    "improvement_potential": <integer 0-35>,
    "breakdown": {{
      "skills_match": <0-100>,
      "experience_relevance": <0-100>,
      "keyword_density": <0-100>,
      "seniority_fit": <0-100>,
      "ats_compliance": <0-100>
    }},
    "strengths": ["2-4 concise strengths"],
    "weaknesses": ["2-4 concise gaps"]
  }},
  "profile_selections": {{
    "skills_to_highlight": ["skills from CV/pool to feature prominently"],
    "skills_to_add_from_pool": ["relevant skills from pool missing from base CV"],
    "skills_to_downplay": ["less relevant skills"],
    "projects_to_feature": ["top 2-4 project titles from pool to feature"],
    "projects_to_demote": ["project titles to omit or de-emphasize"],
    "overall_strategy": "2-3 sentence tailoring plan aligned with the selected TAILORING FOCUS"
  }},
  "keyword_injections": {{
    "must_include": ["exact ATS terms to weave truthfully into the allowed sections"],
    "phrasing_adjustments": ["short actionable bullet/phrasing tips"]
  }}
}}"""


def _fmt_projects(pool):
    rows = []
    for p in (pool or []):
        title = p.get("title") or p.get("name") or "Project"
        tech = p.get("tech_stack") or p.get("tech") or ""
        if isinstance(tech, list):
            tech = ", ".join(str(t) for t in tech if t)
        desc = p.get("description") or ", ".join(p.get("bullets", []) or [])
        rows.append(f"- {title} ({tech}): {desc[:280]}")
    return "\n".join(rows) or "None"


def _fmt_skills(pool):
    by_cat = {}
    for s in (pool or []):
        cat = s.get("category") or "Other"
        name = s.get("name") or ""
        if name:
            by_cat.setdefault(cat, []).append(name)
    return "\n".join([f"- {cat}: {', '.join(names)}" for cat, names in by_cat.items()]) or "None"


def _parse_json_response(raw: str) -> dict:
    cleaned = re.sub(r"^```(?:json)?\s*\n?", "", raw.strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"\n?```\s*$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", cleaned)
        if match:
            return json.loads(match.group(0))
        raise


def strategy_planner_node(state: TailoringState, api_keys: dict, provider: str, model: str) -> dict:
    llm = get_fast_llm(api_keys=api_keys, provider=provider, model=model)

    base_cv = state.get("base_cv") or ""
    if not base_cv and state.get("cv_data"):
        base_cv = json.dumps(state["cv_data"], separators=(",", ":"))

    prompt = PROMPT_TEMPLATE.format(
        focus_block=get_focus_prompt_block(state.get("tailor_focus")),
        job_description_block=wrap_untrusted("job_description", state.get("job_description_raw", ""), "No job description provided."),
        career_profile_block=wrap_untrusted("candidate_career_profile", format_career_profile(state.get("career_profile"))),
        base_cv_block=wrap_untrusted("candidate_cv", base_cv, "No base CV provided."),
        experience_block=wrap_untrusted("candidate_experience", (state.get("experience_text") or "")[:4000], "None"),
        projects_block=wrap_untrusted("candidate_projects", _fmt_projects(state.get("projects_pool", [])), "None"),
        skills_block=wrap_untrusted("candidate_skills", _fmt_skills(state.get("skills_pool", [])), "None"),
    )

    response = llm.invoke([SystemMessage(content=SYSTEM), HumanMessage(content=prompt)])
    raw = extract_text(response)

    try:
        parsed = _parse_json_response(raw)
    except Exception:
        parsed = {}

    job_analysis = parsed.get("job_analysis") or {"job_title": "Target Role", "ats_keywords": []}
    cv_score = parsed.get("cv_score") or {
        "overall_score": 65,
        "improvement_potential": 15,
        "breakdown": {},
        "strengths": [],
        "weaknesses": [],
    }
    profile_selections = parsed.get("profile_selections") or {
        "skills_to_highlight": [],
        "skills_to_add_from_pool": [],
        "skills_to_downplay": [],
        "projects_to_feature": [],
        "projects_to_demote": [],
        "overall_strategy": "",
    }
    keyword_injections = parsed.get("keyword_injections") or {
        "must_include": job_analysis.get("ats_keywords", []),
        "phrasing_adjustments": [],
    }

    return {
        "job_analysis": job_analysis,
        "cv_score": cv_score,
        "profile_selections": profile_selections,
        "keyword_injections": keyword_injections,
    }
