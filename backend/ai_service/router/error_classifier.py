"""
Centralized LLM provider error classification & metadata helpers.
Maps provider-specific exceptions (Groq, OpenAI, Claude, Gemini) into structured
machine-readable error payloads for Node.js and the React UI.
"""
import re
from typing import Any, Optional
from fastapi import HTTPException
from router.progress_events import pretty_provider

ERROR_CODE_INVALID_API_KEY = "INVALID_API_KEY"
ERROR_CODE_DAILY_QUOTA = "DAILY_QUOTA_EXCEEDED"
ERROR_CODE_RATE_LIMIT = "RATE_LIMIT_RPM"
ERROR_CODE_OVERLOADED = "PROVIDER_OVERLOADED"
ERROR_CODE_CONTEXT_TOO_LARGE = "CONTEXT_TOO_LARGE"
ERROR_CODE_AI_ERROR = "AI_ERROR"

_AUTH_ERROR_PHRASES = (
    "invalid_api_key",
    "invalid api key",
    "api_key_invalid",
    "api key not valid",
    "incorrect api key",
    "invalid x-api-key",
    "authentication_error",
    "authentication failed",
    "unauthorized",
    "permission_denied",
    "invalid_authentication",
    "key has expired",
    "api key expired",
)

_DAILY_QUOTA_PHRASES = (
    "per day",
    "requestsperday",
    "free_tier_requests",
    "daily limit",
    "insufficient_quota",
    "exceeded your current quota",
    "quota exceeded",
    "billing hard limit",
    "credit balance is too low",
)

_RATE_LIMIT_PHRASES = (
    "429",
    "rate limit",
    "rate_limit",
    "too many requests",
    "tokens per minute",
    "requests per minute",
    "resource_exhausted",
)

_OVERLOADED_PHRASES = (
    "503",
    "529",
    "504",
    "unavailable",
    "high demand",
    "overloaded",
    "overloaded_error",
    "temporarily at capacity",
    "service busy",
    "timeout",
    "timed out",
    "deadline_exceeded",
    "deadline exceeded",
)

_CONTEXT_TOO_LARGE_PHRASES = (
    "413",
    "payload too large",
    "context_length_exceeded",
    "maximum context length",
    "request too large",
    "prompt is too long",
    "too many tokens",
)


def _extract_status_code(exc: Exception) -> Optional[int]:
    for attr in ("status_code", "code"):
        val = getattr(exc, attr, None)
        if isinstance(val, int) and 100 <= val <= 599:
            return val
    resp = getattr(exc, "response", None)
    if resp is not None:
        status = getattr(resp, "status_code", None)
        if isinstance(status, int) and 100 <= status <= 599:
            return status
    return None


def extract_retry_after_seconds(exc: Exception) -> Optional[int]:
    """Parse provider retry delay hints (e.g. 'retryDelay: 65s', 'retry in 1m30s')."""
    text = f"{type(exc).__name__}: {exc}"

    delay_match = re.search(
        r"retrydelay['\"]?\s*[:=]\s*['\"]?(\d+(?:\.\d+)?)s",
        text,
        flags=re.IGNORECASE,
    )
    if delay_match:
        return max(1, int(round(float(delay_match.group(1)))))

    hm_match = re.search(
        r"(?:retry|try again)\s+in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s",
        text,
        flags=re.IGNORECASE,
    )
    if hm_match:
        h = int(hm_match.group(1) or 0)
        m = int(hm_match.group(2) or 0)
        s = float(hm_match.group(3) or 0)
        return max(1, int(round(h * 3600 + m * 60 + s)))

    sec_match = re.search(
        r"retry[- ]after['\"]?\s*[:=]\s*['\"]?(\d+(?:\.\d+)?)",
        text,
        flags=re.IGNORECASE,
    )
    if sec_match:
        return max(1, int(round(float(sec_match.group(1)))))

    return None


def is_auth_error(exc: Exception) -> bool:
    """Return True when an exception indicates an invalid, revoked, or unauthorized API key."""
    status = _extract_status_code(exc)
    if status in (401, 403):
        return True
    text = f"{type(exc).__name__}: {exc}".lower()
    if any(phrase in text for phrase in _AUTH_ERROR_PHRASES):
        return True
    # Match standalone HTTP 401/403 status tokens in SDK error strings
    if re.search(r"\b(?:error code:|status[: ]*|http[/\d. ]+)(?:401|403)\b", text):
        return True
    return False


def _pick_suggested_provider(
    failed_provider: Optional[str],
    api_keys: Optional[dict[str, Any]] = None,
    provider_issues: Optional[list[dict[str, Any]]] = None,
) -> Optional[str]:
    if not isinstance(api_keys, dict):
        return None
    failed_set = set()
    if failed_provider:
        failed_set.add(failed_provider.lower())
    for issue in provider_issues or []:
        p = issue.get("provider")
        if isinstance(p, str) and p:
            failed_set.add(p.lower())

    for candidate in ("groq", "openai", "claude", "gemini"):
        if candidate in failed_set:
            continue
        token = api_keys.get(f"{candidate}_token")
        if isinstance(token, str) and token.strip():
            return candidate
    return None


def classify_llm_error(
    exc: Exception,
    provider: Optional[str] = None,
    *,
    model: Optional[str] = None,
    api_keys: Optional[dict[str, Any]] = None,
    provider_issues: Optional[list[dict[str, Any]]] = None,
) -> tuple[int, dict[str, Any]]:
    """Classify an LLM exception into (http_status, structured_detail_dict)."""
    prov = (provider or "ai").lower()
    prov_label = pretty_provider(prov)
    status = _extract_status_code(exc)
    text = f"{type(exc).__name__}: {exc}"
    lower = text.lower()
    retry_after = extract_retry_after_seconds(exc)

    suggested = _pick_suggested_provider(prov, api_keys, provider_issues)

    # 1. Invalid / revoked API key
    if is_auth_error(exc):
        return 401, {
            "error_code": ERROR_CODE_INVALID_API_KEY,
            "error": f"Your {prov_label} API key appears invalid or revoked. Please update it in Settings.",
            "message": f"Your {prov_label} API key appears invalid or revoked. Please update it in Settings.",
            "provider": prov,
            "model": model,
            "retry_after_seconds": None,
            "suggested_provider": suggested,
            "suggested_model": suggested,
            "warnings": provider_issues or [],
        }

    # 2. Context / payload too large
    if status == 413 or any(p in lower for p in _CONTEXT_TOO_LARGE_PHRASES):
        return 413, {
            "error_code": ERROR_CODE_CONTEXT_TOO_LARGE,
            "error": f"The request is too large for {prov_label}. Try shorter input or another provider.",
            "message": f"The request is too large for {prov_label}. Try shorter input or another provider.",
            "provider": prov,
            "model": model,
            "retry_after_seconds": None,
            "suggested_provider": suggested,
            "suggested_model": suggested,
            "warnings": provider_issues or [],
        }

    # 3. Daily quota / billing exhaustion
    is_rate_or_quota = (
        status == 429
        or any(p in lower for p in _RATE_LIMIT_PHRASES)
        or "quota" in lower
    )
    if is_rate_or_quota and (
        any(p in lower for p in _DAILY_QUOTA_PHRASES)
        or (retry_after is not None and retry_after >= 120)
    ):
        return 429, {
            "error_code": ERROR_CODE_DAILY_QUOTA,
            "error": f"{prov_label} reached its usage quota limit. Try again later or switch AI provider.",
            "message": f"{prov_label} reached its usage quota limit. Try again later or switch AI provider.",
            "provider": prov,
            "model": model,
            "retry_after_seconds": retry_after,
            "suggested_provider": suggested,
            "suggested_model": suggested,
            "warnings": provider_issues or [],
        }

    # 4. Short-window RPM / TPM rate limit
    if is_rate_or_quota:
        return 429, {
            "error_code": ERROR_CODE_RATE_LIMIT,
            "error": f"{prov_label} rate limit reached (too many requests). Please wait a moment or switch provider.",
            "message": f"{prov_label} rate limit reached (too many requests). Please wait a moment or switch provider.",
            "provider": prov,
            "model": model,
            "retry_after_seconds": retry_after or 60,
            "suggested_provider": suggested,
            "suggested_model": suggested,
            "warnings": provider_issues or [],
        }

    # 5. Provider overload / high demand / timeout
    if status in (503, 504, 529) or any(p in lower for p in _OVERLOADED_PHRASES):
        return 503, {
            "error_code": ERROR_CODE_OVERLOADED,
            "error": f"{prov_label} servers are currently experiencing high demand. Please try again shortly or switch provider.",
            "message": f"{prov_label} servers are currently experiencing high demand. Please try again shortly or switch provider.",
            "provider": prov,
            "model": model,
            "retry_after_seconds": retry_after or 120,
            "suggested_provider": suggested,
            "suggested_model": suggested,
            "warnings": provider_issues or [],
        }

    # 6. Generic fallback
    return 500, {
        "error_code": ERROR_CODE_AI_ERROR,
        "error": f"{prov_label} encountered an unexpected error. Please try again.",
        "message": f"{prov_label} encountered an unexpected error. Please try again.",
        "raw_error": str(exc)[:300],
        "provider": prov,
        "model": model,
        "retry_after_seconds": None,
        "suggested_provider": suggested,
        "suggested_model": suggested,
        "warnings": provider_issues or [],
    }


def extract_llm_meta(llm: Any, requested_provider: Optional[str]) -> dict[str, Any]:
    """Extract fallback and warning metadata from an LLMRouter model instance."""
    req = (requested_provider or "groq").lower()
    used = getattr(llm, "last_used_provider", None) or req
    model_used = getattr(llm, "last_used_model", None)
    raw_issues = getattr(llm, "provider_issues", None) or []
    warnings = list(raw_issues) if isinstance(raw_issues, list) else []
    fallback_used = isinstance(used, str) and used.lower() != req

    fallback_reason = None
    if fallback_used and warnings:
        for w in warnings:
            if (w.get("provider") or "").lower() == req:
                fallback_reason = w.get("error_code")
                break

    return {
        "requested_provider": req,
        "provider_used": used.lower() if isinstance(used, str) else req,
        "model_used": model_used,
        "fallback_used": fallback_used,
        "fallback_reason": fallback_reason,
        "warnings": warnings,
    }


def _attach_error_context(exc: Exception, provider: str, issues: list[dict[str, Any]]) -> None:
    try:
        setattr(exc, "_jobpilot_provider", provider)
        setattr(exc, "_jobpilot_provider_issues", list(issues))
    except Exception:
        pass


def build_http_exception(
    exc: Exception,
    provider: Optional[str] = None,
    *,
    api_keys: Optional[dict[str, Any]] = None,
    llm: Any = None,
) -> HTTPException:
    if isinstance(exc, HTTPException):
        return exc
    issues = getattr(llm, "provider_issues", None) if llm is not None else None
    if not issues:
        issues = getattr(exc, "_jobpilot_provider_issues", None)
    model = getattr(llm, "last_used_model", None) if llm is not None else None
    effective_provider = getattr(exc, "_jobpilot_provider", None) or provider
    if issues and isinstance(issues, list) and not getattr(exc, "_jobpilot_provider", None):
        first_prov = issues[0].get("provider")
        if first_prov:
            effective_provider = first_prov
    status_code, detail = classify_llm_error(
        exc,
        effective_provider,
        model=model,
        api_keys=api_keys,
        provider_issues=issues,
    )
    return HTTPException(status_code=status_code, detail=detail)
