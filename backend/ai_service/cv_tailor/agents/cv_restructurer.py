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

SYSTEM = """You are an expert CV writer who creates compelling, ATS-optimized CVs.
Output ONLY the final CV in clean Markdown — no JSON, no explanation, no preamble.

CRITICAL TRUTHFULNESS RULES:
- NEVER invent companies, job titles, dates, degrees, or projects not in the candidate's Base CV, Experience Text, Projects Pool, or Skills Pool.
- Preserve the candidate's real personal details, work history, projects, and education while tailoring wording and emphasis.

CV FORMAT RULES:
- Use # ONLY for the candidate's full name (do NOT put a job title subtitle as ##)
- Use ## ONLY for top-level section headers: ## Summary, ## Technical Skills, ## Experience, ## Projects, ## Education, ## Additional Information
- Use ### for individual roles/projects inside sections
- Use bullet points (-) for all lists
- Past tense for past roles, present tense for current role
- Strong action verbs to start each bullet (Led, Built, Designed, Delivered, Reduced)
- Include quantifiable results where present in the candidate's background
- Write a crisp 3-line tailored ## Summary targeting the exact role and top skills
- NO tables, NO graphics, NO special characters that ATS can't read
- Keep it to 1-2 pages worth of content"""

PROMPT_TEMPLATE = """Produce a tailored CV strictly honoring the TAILORING FOCUS and analysis below.

{focus_block}

CANDIDATE ORIGINAL CV:
{base_cv}

JOB ANALYSIS (target role):
{job_analysis}

PROFILE SELECTIONS (what to add/promote/demote):
{profile_selections}

KEYWORD INJECTION PLAN (follow this):
{keyword_injections}

FULL PROJECTS POOL (use featured ones, demote others):
{projects_pool}

FULL SKILLS POOL (use recommended ones):
{skills_pool}

EXPERIENCE TEXT (raw, mine for bullets):
{experience_text}

Instructions:
1. Start with a strong tailored Summary section
2. List Technical Skills — prominently feature the highlighted/added ones
3. Experience section — reorder bullets so most relevant to the job come first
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
        base_cv=base_cv or "No base CV provided — construct from profile data below",
        job_analysis=json.dumps(state["job_analysis"], separators=(",", ":")),
        profile_selections=json.dumps(selections, separators=(",", ":")),
        keyword_injections=json.dumps(state.get("keyword_injections", {}), separators=(",", ":")),
        projects_pool=fmt_projects(filtered_projects),
        skills_pool=fmt_skills(state.get("skills_pool", [])),
        experience_text=state.get("experience_text", "") or "No experience text",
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
