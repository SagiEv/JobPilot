"""
Agent 5 — CV Restructurer
Produces the full restructured CV in Markdown.
Uses: power LLM (creative + largest task)
"""
import json
from langchain_core.messages import HumanMessage, SystemMessage
from cv_tailor.state import TailoringState
from cv_tailor.agents.focus_instructions import get_focus_prompt_block
from llm import get_power_llm, extract_text
from router.prompt_security import (
    ANTI_HALLUCINATION_AND_SECURITY_RULES,
    format_career_profile,
    wrap_untrusted,
)

SYSTEM = f"""You are an expert CV writer who creates compelling, ATS-optimized CVs.
Output ONLY the final CV in clean Markdown — no JSON, no explanation, no preamble.

{ANTI_HALLUCINATION_AND_SECURITY_RULES}
- Preserve the candidate's real personal details, work history, projects, and education while tailoring wording and emphasis.

CV FORMAT RULES:
- Use # ONLY for the candidate's full name (do NOT put a job title subtitle as ##)
- Use ## ONLY for top-level section headers: ## Summary, ## Technical Skills, ## Experience, ## Projects, ## Education, ## Additional Information
- Use ### for individual roles/projects inside sections
- Use bullet points (-) for all lists
- Past tense for past roles, present tense for current role (verified against Career & Goals)
- Strong action verbs to start each bullet (Led, Built, Designed, Delivered, Reduced)
- Include quantifiable results ONLY where present in the candidate's background
- Write a crisp 3-line tailored ## Summary targeting the exact role and top skills without inventing experience years or seniority
- NO tables, NO graphics, NO special characters that ATS can't read
- Keep it to 1-2 pages worth of content"""

PROMPT_TEMPLATE = """Produce a tailored CV strictly honoring the TAILORING FOCUS, Career & Goals ground truth, and analysis below.

{focus_block}

{career_profile_block}

{base_cv_block}

{job_analysis_block}

{profile_selections_block}

{keyword_injections_block}

{projects_block}

{skills_block}

{experience_block}

Instructions:
1. Start with a strong tailored Summary section strictly respecting the Verified Experience Ceiling
2. List Technical Skills — prominently feature the highlighted/added ones
3. Experience section — reorder bullets so most relevant to the job come first (never invent companies, roles, dates, or years)
4. Projects section — feature recommended projects, move demoted ones to end or remove
5. Keep Education, Certifications as-is
6. Weave in ATS keywords naturally throughout
7. Output ONLY the Markdown CV — nothing else"""


def cv_restructurer_node(state: TailoringState, api_keys: dict, provider: str, model: str) -> dict:
    llm = get_power_llm(api_keys=api_keys, provider=provider, model=model)

    def fmt_projects(pool):
        rows = []
        for p in (pool or []):
            title = p.get("title") or p.get("name") or "Project"
            tech = p.get("tech_stack") or p.get("tech") or ""
            if isinstance(tech, list):
                tech = ", ".join(str(t) for t in tech if t)
            desc = p.get("description") or ", ".join(p.get("bullets", []) or [])
            rows.append(f"- **{title}** | {tech} — {desc}")
        return "\n".join(rows) or "No projects data"

    def fmt_skills(pool):
        by_cat = {}
        for s in (pool or []):
            cat = s.get("category") or "Other"
            name = s.get("name") or ""
            if name:
                by_cat.setdefault(cat, []).append(name)
        return "\n".join([f"**{cat}**: {', '.join(names)}" for cat, names in by_cat.items()]) or "No skills"

    base_cv = state.get("base_cv") or ""
    if not base_cv and state.get("cv_data"):
        cv_data = state["cv_data"]
        base_cv = "\n\n".join([
            f"## {k.title()}\n{v}" for k, v in cv_data.items() if v
        ])

    # Prune demoted projects when profile_selector has narrowed them down
    selections = state.get("profile_selections", {}) or {}
    demoted_projects = {
        str(p).strip().lower() for p in (selections.get("projects_to_demote") or []) if p
    }
    raw_projects = state.get("projects_pool", []) or []
    filtered_projects = [
        p for p in raw_projects
        if str(p.get("title") or p.get("name") or "").strip().lower() not in demoted_projects
    ] or raw_projects

    prompt = PROMPT_TEMPLATE.format(
        focus_block=get_focus_prompt_block(state.get("tailor_focus")),
        career_profile_block=wrap_untrusted("candidate_career_profile", format_career_profile(state.get("career_profile"))),
        base_cv_block=wrap_untrusted("candidate_cv", base_cv, "No base CV provided — construct only from verified profile data below"),
        job_analysis_block=wrap_untrusted("job_analysis", json.dumps(state["job_analysis"], separators=(",", ":"))),
        profile_selections_block=wrap_untrusted("profile_selections", json.dumps(selections, separators=(",", ":"))),
        keyword_injections_block=wrap_untrusted("keyword_injections", json.dumps(state.get("keyword_injections", {}), separators=(",", ":"))),
        projects_block=wrap_untrusted("candidate_projects", fmt_projects(filtered_projects), "No projects data"),
        skills_block=wrap_untrusted("candidate_skills", fmt_skills(state.get("skills_pool", [])), "No skills"),
        experience_block=wrap_untrusted("candidate_experience", state.get("experience_text", ""), "No experience text"),
    )
    messages = [SystemMessage(content=SYSTEM), HumanMessage(content=prompt)]
    # Let network/API errors bubble up to the router
    response = llm.invoke(messages)
    
    try:
        cv_md = extract_text(response).strip()
        restructured = {"markdown": cv_md, "restructure_success": True}
    except Exception as e:
        restructured = {
            "markdown": base_cv,
            "restructure_success": False,
            "error": str(e),
        }
    return {"restructured_cv": restructured}
