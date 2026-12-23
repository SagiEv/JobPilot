"""
Dynamic Live Model Auto-Discovery Fallback
==========================================
When all static registry model IDs for a provider return 404 / model_not_found
(e.g. after a provider renames or deprecates a model), this module queries the
provider's live `/v1/models` endpoint using the user's own API key, filters and
ranks suitable chat models, and caches the result for 6 hours per (provider, key_scope).

Zero overhead on the normal happy path — only called after a runtime 404/deprecated error.
"""

from __future__ import annotations

import logging
import re
import time
from typing import Iterable

import httpx

logger = logging.getLogger(__name__)

DISCOVERY_CACHE_TTL_SECONDS = 6 * 3600
DISCOVERY_HTTP_TIMEOUT_SECONDS = 8.0

# Key: (provider_name, key_scope) -> (expires_at_monotonic, ranked_model_ids)
_DISCOVERY_CACHE: dict[tuple[str, str], tuple[float, list[str]]] = {}

_NOT_FOUND_PHRASES = (
    "model not found",
    "model_not_found",
    "not_found_error",
    "does not exist",
    "deprecated",
    "decommissioned",
    "invalid model",
    "model_not_active",
    "404",
    "not_found",
)

_OPENAI_EXCLUDE_MARKERS = (
    "embedding",
    "whisper",
    "tts",
    "dall-e",
    "moderation",
    "realtime",
    "audio",
    "transcribe",
    "image",
    "sora",
    "search",
    "ft:",
    "babbage",
    "davinci",
    "codex",
    "computer-use",
    "instruct",
)

_GEMINI_EXCLUDE_MARKERS = (
    "embedding",
    "imagen",
    "veo",
    "aqa",
    "tts",
    "native-audio",
    "robotics",
    "learnlm",
    "gemma",
)

_GROQ_EXCLUDE_MARKERS = (
    "whisper",
    "guard",
    "tts",
    "playai",
    "distil-whisper",
    "orpheus",
)


def is_model_not_found_error(exc: Exception) -> bool:
    """Return True if an exception indicates a missing, renamed, or deprecated model ID."""
    text = f"{type(exc).__name__}: {exc}".lower()
    if any(code in text for code in ("401", "403", "invalid_api_key", "authentication", "429", "503", "529")):
        return False
    return any(phrase in text for phrase in _NOT_FOUND_PHRASES)


def _extract_version_tuple(model_id: str) -> tuple[int, ...]:
    nums = [int(n) for n in re.findall(r"\d+", model_id)]
    # Ignore 8-digit YYYYMMDD date snapshots when comparing major/minor family versions
    non_date = [n for n in nums if n < 20000000]
    return tuple(non_date[:3]) if non_date else (0,)


def rank_openai_models(model_ids: Iterable[str]) -> list[str]:
    candidates: list[str] = []
    for mid in model_ids:
        if not isinstance(mid, str) or not mid:
            continue
        low = mid.lower()
        if any(ex in low for ex in _OPENAI_EXCLUDE_MARKERS):
            continue
        if not (low.startswith("gpt-") or low.startswith("chatgpt-")):
            continue
        # Skip dated snapshot duplicates if a clean alias exists (handled via score below)
        candidates.append(mid)

    def _score(mid: str) -> tuple[int, tuple[int, ...], int, str]:
        low = mid.lower()
        is_dated = 1 if re.search(r"-\d{4}-\d{2}-\d{2}$", low) else 0
        tier = 0
        if "terra" in low or "sol" in low:
            tier = 4
        elif "mini" in low or "luna" in low or "4o" in low:
            tier = 3
        elif "astra" in low or "4.1" in low:
            tier = 2
        else:
            tier = 1
        return (1 - is_dated, _extract_version_tuple(low), tier, low)

    return sorted(set(candidates), key=_score, reverse=True)


def rank_claude_models(model_ids: Iterable[str]) -> list[str]:
    candidates = [
        mid for mid in model_ids
        if isinstance(mid, str) and mid.lower().startswith("claude-")
    ]

    def _score(mid: str) -> tuple[int, tuple[int, ...], int, str]:
        low = mid.lower()
        is_dated = 1 if re.search(r"-\d{8}$", low) else 0
        family = 0
        if "sonnet" in low:
            family = 3
        elif "haiku" in low:
            family = 2
        elif "opus" in low:
            family = 1
        return (family, _extract_version_tuple(low), 1 - is_dated, low)

    return sorted(set(candidates), key=_score, reverse=True)


def rank_gemini_models(model_ids: Iterable[str]) -> list[str]:
    candidates: list[str] = []
    for mid in model_ids:
        if not isinstance(mid, str) or not mid:
            continue
        clean = mid.replace("models/", "")
        low = clean.lower()
        if not low.startswith("gemini-"):
            continue
        if any(ex in low for ex in _GEMINI_EXCLUDE_MARKERS):
            continue
        candidates.append(clean)

    def _score(mid: str) -> tuple[int, tuple[int, ...], int, str]:
        low = mid.lower()
        is_exp = 1 if ("exp" in low or "preview" in low) else 0
        tier = 3 if ("flash" in low and "lite" not in low) else (2 if "flash-lite" in low else 1)
        return (1 - is_exp, _extract_version_tuple(low), tier, low)

    return sorted(set(candidates), key=_score, reverse=True)


def rank_groq_models(model_ids: Iterable[str]) -> list[str]:
    candidates: list[str] = []
    for mid in model_ids:
        if not isinstance(mid, str) or not mid:
            continue
        low = mid.lower()
        if any(ex in low for ex in _GROQ_EXCLUDE_MARKERS):
            continue
        candidates.append(mid)

    def _score(mid: str) -> tuple[int, tuple[int, ...], str]:
        low = mid.lower()
        tier = 3 if "gpt-oss" in low else (2 if "llama" in low or "qwen" in low else 1)
        return (tier, _extract_version_tuple(low), low)

    return sorted(set(candidates), key=_score, reverse=True)


_RANKERS = {
    "openai": rank_openai_models,
    "claude": rank_claude_models,
    "gemini": rank_gemini_models,
    "groq": rank_groq_models,
}


def _fetch_live_model_ids(provider: str, api_key: str) -> list[str]:
    prov = (provider or "").lower()
    if prov == "openai":
        resp = httpx.get(
            "https://api.openai.com/v1/models",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=DISCOVERY_HTTP_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        return [m["id"] for m in resp.json().get("data", []) if isinstance(m, dict) and m.get("id")]

    if prov == "claude":
        resp = httpx.get(
            "https://api.anthropic.com/v1/models",
            headers={
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            timeout=DISCOVERY_HTTP_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        return [m["id"] for m in resp.json().get("data", []) if isinstance(m, dict) and m.get("id")]

    if prov == "gemini":
        resp = httpx.get(
            "https://generativelanguage.googleapis.com/v1beta/models",
            params={"key": api_key, "pageSize": 100},
            timeout=DISCOVERY_HTTP_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        return [
            m.get("name", "").replace("models/", "")
            for m in resp.json().get("models", [])
            if isinstance(m, dict) and m.get("name")
        ]

    if prov == "groq":
        resp = httpx.get(
            "https://api.groq.com/openai/v1/models",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=DISCOVERY_HTTP_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        return [m["id"] for m in resp.json().get("data", []) if isinstance(m, dict) and m.get("id")]

    return []


def get_cached_discovered_models(provider: str, key_scope: str = "global") -> list[str]:
    """Return previously discovered models if still warm in cache."""
    entry = _DISCOVERY_CACHE.get(((provider or "").lower(), key_scope))
    if not entry:
        return []
    expires_at, models = entry
    if time.monotonic() >= expires_at:
        _DISCOVERY_CACHE.pop(((provider or "").lower(), key_scope), None)
        return []
    return list(models)


def clear_discovery_cache() -> None:
    """Clear in-memory model discovery cache (useful in tests)."""
    _DISCOVERY_CACHE.clear()


def discover_live_models(
    provider: str,
    api_key: str,
    *,
    key_scope: str = "global",
    exclude_models: Iterable[str] = (),
    max_results: int = 2,
    force_refresh: bool = False,
) -> list[str]:
    """Fetch, filter, rank, and cache live chat model IDs for a provider using the user's key."""
    prov = (provider or "").lower()
    ranker = _RANKERS.get(prov)
    if not ranker or not api_key:
        return []

    excluded = {m.lower() for m in exclude_models if isinstance(m, str)}
    ranked = [] if force_refresh else get_cached_discovered_models(prov, key_scope)

    if not ranked:
        try:
            raw_ids = _fetch_live_model_ids(prov, api_key)
            ranked = ranker(raw_ids)
            if ranked:
                _DISCOVERY_CACHE[(prov, key_scope)] = (
                    time.monotonic() + DISCOVERY_CACHE_TTL_SECONDS,
                    ranked,
                )
                logger.info(
                    "Auto-discovered %d live %s model(s); top candidates: %s",
                    len(ranked),
                    prov,
                    ranked[:max_results],
                )
        except Exception as exc:
            logger.warning("Live model auto-discovery failed for %s: %s", prov, exc)
            return []

    filtered = [m for m in ranked if m.lower() not in excluded]
    return filtered[:max_results]
