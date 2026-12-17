"""
Deterministic score normalization (0-100) and ATS keyword/score reconciliation
so Fast and Deep modes always produce consistent, accurate report metrics even on smaller fallback models.
"""
import re
from typing import Iterable


def normalize_score_100(value, default: int = 65) -> int:
    """Normalize either a 0-10 score (e.g. 6.5 -> 65) or a 0-100 score into an integer 0..100."""
    if value is None:
        return default
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    if num <= 0:
        return 0
    if num <= 10.0:
        num = num * 10.0
    return int(round(max(0.0, min(100.0, num))))


def _keyword_present_in_text(keyword: str, haystack: str) -> bool:
    kw = (keyword or "").strip().lower()
    if not kw or not haystack:
        return False
    escaped = re.escape(kw)
    prefix = r"(?<![a-z0-9])" if re.match(r"^[a-z0-9]", kw) else ""
    suffix = r"(?![a-z0-9])" if re.search(r"[a-z0-9]$", kw) else ""
    if re.search(f"{prefix}{escaped}{suffix}", haystack, flags=re.IGNORECASE):
        return True
    # Handle hyphen/space variants ("CI/CD" vs "CI CD", "Full-Stack" vs "Full Stack")
    relaxed = re.sub(r"[-_/]+", " ", kw)
    if relaxed != kw:
        relaxed_haystack = re.sub(r"[-_/]+", " ", haystack)
        escaped_r = re.escape(relaxed)
        if re.search(f"{prefix}{escaped_r}{suffix}", relaxed_haystack, flags=re.IGNORECASE):
            return True
    return False


def _dedupe_preserve_order(items: Iterable[str]) -> list[str]:
    seen = set()
    out = []
    for raw in items or []:
        if not isinstance(raw, str):
            continue
        clean = raw.strip()
        key = clean.lower()
        if clean and key not in seen:
            seen.add(key)
            out.append(clean)
    return out


def reconcile_ats_metrics(
    cv_markdown: str,
    target_keywords: list[str] | None,
    model_ats_score: int | float | None = None,
    model_found: list[str] | None = None,
    model_missing: list[str] | None = None,
) -> tuple[int, list[str], list[str]]:
    """
    Reconcile LLM-reported ATS metrics with deterministic matching against `cv_markdown`.
    Guarantees a realistic 1..10 ATS score and populated found/missing keyword lists.
    """
    cv_text = (cv_markdown or "").strip()
    lower_cv = cv_text.lower()

    candidate_pool = _dedupe_preserve_order(
        list(target_keywords or []) + list(model_found or []) + list(model_missing or [])
    )

    found = _dedupe_preserve_order(model_found or [])
    missing = _dedupe_preserve_order(model_missing or [])

    # If the model left keyword lists empty, compute them deterministically from target_keywords
    if not found and not missing and candidate_pool and cv_text:
        for kw in candidate_pool:
            if _keyword_present_in_text(kw, lower_cv):
                found.append(kw)
            else:
                missing.append(kw)
    elif candidate_pool and cv_text:
        # Also catch any target_keywords missed by the model
        accounted = {k.lower() for k in found} | {k.lower() for k in missing}
        for kw in candidate_pool:
            if kw.lower() in accounted:
                continue
            if _keyword_present_in_text(kw, lower_cv):
                found.append(kw)
            else:
                missing.append(kw)

    # Validate or compute ATS score (1..10)
    score_int = 0
    if model_ats_score is not None:
        try:
            raw_s = float(model_ats_score)
            # If model accidentally returned 0-100 (e.g. 85), scale to 1-10
            if raw_s > 10:
                raw_s = raw_s / 10.0
            score_int = int(round(raw_s))
        except (TypeError, ValueError):
            score_int = 0

    if score_int <= 0:
        # Structural score (0..4): headings + bullet points + reasonable length
        structure_pts = 0.0
        if re.search(r"^##\s+summary", cv_text, flags=re.IGNORECASE | re.MULTILINE):
            structure_pts += 1.0
        if re.search(r"^##\s+.*experience", cv_text, flags=re.IGNORECASE | re.MULTILINE):
            structure_pts += 1.0
        if re.search(r"^##\s+.*skills", cv_text, flags=re.IGNORECASE | re.MULTILINE):
            structure_pts += 1.0
        if re.search(r"^\s*[-*•]\s+", cv_text, flags=re.MULTILINE):
            structure_pts += 1.0

        # Keyword coverage score (0..6)
        total_kw = len(found) + len(missing)
        if total_kw > 0:
            coverage_ratio = len(found) / total_kw
            kw_pts = coverage_ratio * 6.0
        else:
            kw_pts = 4.0 if len(cv_text) >= 200 else 2.0

        score_int = max(1, min(10, int(round(structure_pts + kw_pts))))
    else:
        score_int = max(1, min(10, score_int))

    return score_int, found, missing
