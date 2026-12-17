"""
Shared Tailoring Focus rules injected into both Fast Mode (single_shot_tailor)
and Deep Mode (strategy_planner, cv_restructurer, ats_polish).
"""

VALID_FOCUSES = ("full", "skills", "reorder", "summary")

FOCUS_LABELS = {
    "full": "Full Tailor",
    "skills": "Highlight Matching Skills",
    "reorder": "Reorder by Relevance",
    "summary": "Summary Only",
}

FOCUS_INSTRUCTIONS = {
    "full": (
        "TAILORING FOCUS = FULL TAILOR (ALL SECTIONS):\n"
        "- Rewrite ## Summary to strongly target this role and top ATS keywords.\n"
        "- Promote and organize ## Technical Skills (featuring job-matched skills first and adding truthful relevant skills from the pool).\n"
        "- Reorder and refine ## Experience bullets and ## Projects so the most role-relevant achievements stand out first.\n"
        "- Weave truthful ATS keywords naturally across Summary, Skills, Experience, and Projects."
    ),
    "skills": (
        "TAILORING FOCUS = HIGHLIGHT MATCHING SKILLS:\n"
        "- Primary objective: Optimize ## Technical Skills by grouping job-critical skills first and adding truthful matching skills from the Skills Pool.\n"
        "- Lightly surface matching technical skill names inside existing Experience/Project bullets ONLY where truthful and already supported.\n"
        "- Keep the candidate's overall Summary, Experience structure, Projects, and Education wording largely intact — do NOT rewrite unrelated prose."
    ),
    "reorder": (
        "TAILORING FOCUS = REORDER EXPERIENCE & PROJECTS BY RELEVANCE:\n"
        "- Primary objective: Re-rank bullet points within each role, reorder ## Projects (putting the most relevant projects first and omitting or demoting irrelevant ones), and order skill categories by relevance to this job.\n"
        "- Preserve the candidate's original phrasing, tone, and wording as closely as possible — prioritize ordering and selection over rewriting sentences."
    ),
    "summary": (
        "TAILORING FOCUS = ADJUST SUMMARY / OBJECTIVE ONLY:\n"
        "- Primary objective: Rewrite ONLY the ## Summary section (3–4 high-impact lines) to tightly align the candidate's real background with this job description and its top ATS keywords.\n"
        "- Preserve ## Technical Skills, ## Experience, ## Projects, ## Education, and ## Additional Information VERBATIM from the candidate's Base CV — do NOT modify, omit, or rewrite bullets outside ## Summary."
    ),
}


def normalize_focus(mode: str | None) -> str:
    cleaned = (mode or "full").strip().lower()
    return cleaned if cleaned in VALID_FOCUSES else "full"


def get_focus_label(mode: str | None) -> str:
    return FOCUS_LABELS[normalize_focus(mode)]


def get_focus_prompt_block(mode: str | None) -> str:
    return FOCUS_INSTRUCTIONS[normalize_focus(mode)]
