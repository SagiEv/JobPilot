import hashlib
import inspect
import logging
import random
import re
import time
from typing import Any, Optional
from fastapi import HTTPException
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.runnables import Runnable, RunnableConfig
from interfaces.llm_provider import LLMProvider
from providers.groq_provider import GroqProvider
from providers.openai_provider import OpenAIProvider
from providers.claude_provider import ClaudeProvider
from providers.gemini_provider import GeminiProvider
from providers.model_registry import get_default_model, get_fallback_models
from providers.model_discovery import (
    discover_live_models,
    get_cached_discovered_models,
    is_model_not_found_error,
)
from router.rate_limiter import rate_limiter
from router.progress_events import emit_progress, pretty_provider
from router.error_classifier import (
    classify_llm_error,
    is_auth_error,
    _attach_error_context,
    ERROR_CODE_INVALID_API_KEY,
    ERROR_CODE_RATE_LIMIT,
)

logger = logging.getLogger(__name__)

# In-memory cooldowns scoped per (provider, model, api_key_hash) so one BYOK user
# hitting a quota/429 never poisons other users' requests.
MODEL_COOLDOWN_SECONDS = 300.0        # 5 min for 503/504/RPM spikes
DAILY_QUOTA_MIN_COOLDOWN = 1800.0     # 30 min floor for daily quota exhaustion
DAILY_QUOTA_MAX_COOLDOWN = 21600.0    # 6 hr cap for daily quota exhaustion
MAX_COOLDOWN_ENTRIES = 2000
_MODEL_COOLDOWN_UNTIL: dict[tuple[str, str, str], float] = {}
_DAILY_EXHAUSTED_UNTIL: dict[tuple[str, str, str], float] = {}

# Preferred cross-provider fallback order when all models of the primary provider are unavailable
CROSS_PROVIDER_ORDER = ("groq", "openai", "claude", "gemini")

# Pass-level backoff delays (seconds) when ALL non-exhausted candidates fail with transient errors
TRANSIENT_RETRY_BACKOFFS = (2.5, 5.0)


def _api_key_scope(api_key: str | None) -> str:
    """Return a short non-reversible scope hash for a BYOK API key."""
    if not api_key or not isinstance(api_key, str) or not api_key.strip():
        return "global"
    return hashlib.sha256(api_key.strip().encode("utf-8")).hexdigest()[:12]


def _prune_cooldown_map(store: dict[tuple[str, str, str], float], now: float) -> None:
    if len(store) < MAX_COOLDOWN_ENTRIES:
        return
    expired = [k for k, until in store.items() if now >= until]
    for k in expired:
        store.pop(k, None)
    while len(store) >= MAX_COOLDOWN_ENTRIES:
        oldest_key = next(iter(store))
        store.pop(oldest_key, None)


def clear_model_cooldowns() -> None:
    """Clear in-memory model cooldown & daily quota caches (used in tests and resets)."""
    _MODEL_COOLDOWN_UNTIL.clear()
    _DAILY_EXHAUSTED_UNTIL.clear()


def _is_model_on_cooldown(provider_name: str, model_name: str, key_scope: str = "global") -> bool:
    now = time.monotonic()
    return now < _MODEL_COOLDOWN_UNTIL.get((provider_name, model_name, key_scope), 0.0)


def _is_model_daily_exhausted(provider_name: str, model_name: str, key_scope: str = "global") -> bool:
    return time.monotonic() < _DAILY_EXHAUSTED_UNTIL.get((provider_name, model_name, key_scope), 0.0)


def _mark_model_cooldown(
    provider_name: str,
    model_name: str,
    ttl: float = MODEL_COOLDOWN_SECONDS,
    key_scope: str = "global",
) -> None:
    now = time.monotonic()
    _prune_cooldown_map(_MODEL_COOLDOWN_UNTIL, now)
    _MODEL_COOLDOWN_UNTIL[(provider_name, model_name, key_scope)] = now + ttl


def _mark_model_daily_exhausted(
    provider_name: str,
    model_name: str,
    ttl: float,
    key_scope: str = "global",
) -> None:
    now = time.monotonic()
    clamped = min(max(ttl, DAILY_QUOTA_MIN_COOLDOWN), DAILY_QUOTA_MAX_COOLDOWN)
    until = now + clamped
    _prune_cooldown_map(_DAILY_EXHAUSTED_UNTIL, now)
    _prune_cooldown_map(_MODEL_COOLDOWN_UNTIL, now)
    _DAILY_EXHAUSTED_UNTIL[(provider_name, model_name, key_scope)] = until
    _MODEL_COOLDOWN_UNTIL[(provider_name, model_name, key_scope)] = until


def _detect_daily_quota_cooldown(exc: Exception) -> Optional[float]:
    """Detects daily quota 429 errors (e.g. Google Free Tier 20 req/day) and returns cooldown seconds."""
    text = f"{type(exc).__name__}: {exc}"
    lower = text.lower()
    is_429 = "429" in lower or "resource_exhausted" in lower or "quota" in lower
    if not is_429:
        return None

    is_daily = any(
        marker in lower
        for marker in ("per day", "requestsperday", "free_tier_requests", "daily limit")
    )

    # Parse Google's retryDelay: '65641s' or 'Please retry in 18h14m...'
    retry_sec: Optional[float] = None
    delay_match = re.search(r"retrydelay['\"]?\s*[:=]\s*['\"]?(\d+(?:\.\d+)?)s", text, flags=re.IGNORECASE)
    if delay_match:
        retry_sec = float(delay_match.group(1))
    else:
        hm_match = re.search(r"retry\s+in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s", text, flags=re.IGNORECASE)
        if hm_match:
            h = int(hm_match.group(1) or 0)
            m = int(hm_match.group(2) or 0)
            s = float(hm_match.group(3) or 0)
            retry_sec = h * 3600 + m * 60 + s

    if is_daily or (retry_sec is not None and retry_sec >= 120):
        return retry_sec if retry_sec is not None else DAILY_QUOTA_MIN_COOLDOWN
    return None


class _FallbackChatModel(Runnable):
    """Wraps primary + fallback BaseChatModels (including cross-provider fallbacks),
    automatically falling back on runtime model-not-found, 503, 504, or 429 errors,
    skipping daily-quota-exhausted models, and retrying transient spikes with backoff."""

    _FALLBACK_ERROR_PHRASES = (
        "model not found", "model_not_found", "deprecated",
        "decommissioned", "not available", "does not exist",
        "invalid model", "model_not_active",
        "503", "unavailable", "high demand", "overloaded",
        "429", "rate limit", "resource_exhausted", "not_found", "404",
        "timeout", "timed out", "504", "deadline_exceeded", "deadline exceeded",
    )

    _TRANSIENT_ERROR_PHRASES = (
        "503", "unavailable", "high demand", "overloaded",
        "429", "rate limit", "resource_exhausted",
        "timeout", "timed out", "504", "deadline_exceeded", "deadline exceeded",
    )

    def __init__(
        self,
        models: list[BaseChatModel],
        model_names: list[str],
        provider_name: str,
        provider_names: list[str] | None = None,
        key_scopes: list[str] | None = None,
        discovery_factory: Any = None,
    ) -> None:
        self._models = models
        self._model_names = model_names
        self._provider_name = provider_name
        self._provider_names = provider_names or [provider_name] * len(models)
        self._key_scopes = key_scopes or ["global"] * len(models)
        self._discovery_factory = discovery_factory
        self.last_used_provider: str | None = None
        self.last_used_model: str | None = None
        self.provider_issues: list[dict[str, Any]] = []

    @classmethod
    def is_recoverable(cls, exc: Exception) -> bool:
        error_str = f"{type(exc).__name__}: {exc}".lower()
        return any(phrase in error_str for phrase in cls._FALLBACK_ERROR_PHRASES)

    @classmethod
    def is_transient(cls, exc: Exception) -> bool:
        error_str = f"{type(exc).__name__}: {exc}".lower()
        return any(phrase in error_str for phrase in cls._TRANSIENT_ERROR_PHRASES)

    def _ordered_candidates(self, runnables: list[Any]) -> list[tuple[Any, str, str, str]]:
        quads = list(zip(runnables, self._model_names, self._provider_names, self._key_scopes))
        healthy = [
            q for q in quads
            if not _is_model_daily_exhausted(q[2], q[1], q[3]) and not _is_model_on_cooldown(q[2], q[1], q[3])
        ]
        transient_cooled = [
            q for q in quads
            if not _is_model_daily_exhausted(q[2], q[1], q[3]) and _is_model_on_cooldown(q[2], q[1], q[3])
        ]
        # Skip daily-quota-exhausted models completely whenever any non-exhausted model exists
        non_exhausted = healthy + transient_cooled
        if non_exhausted:
            return non_exhausted
        return quads

    def _record_issue(self, provider: str, model: str, exc: Exception) -> dict[str, Any]:
        _, classified = classify_llm_error(exc, provider, model=model)
        entry = {
            "provider": provider,
            "model": model,
            "error_code": classified["error_code"],
            "message": classified["message"],
            "retry_after_seconds": classified.get("retry_after_seconds"),
        }
        # Avoid duplicate entries for the same (provider, error_code) in a single call
        if not any(
            existing.get("provider") == provider and existing.get("error_code") == entry["error_code"]
            for existing in self.provider_issues
        ):
            self.provider_issues.append(entry)
        return entry

    def _invoke_with_resilience(
        self,
        runnables: list[Any],
        *args: Any,
        structured_schema: Any = None,
        structured_kwargs: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> Any:
        if not runnables:
            raise RuntimeError(f"No models available to invoke for provider {self._provider_name}")

        self.provider_issues = []
        total_passes = 1 + len(TRANSIENT_RETRY_BACKOFFS)
        last_exc: Exception | None = None
        auth_failed_providers: set[str] = set()
        not_found_by_provider: dict[str, set[str]] = {}
        discovered_providers: set[str] = set()

        for pass_idx in range(total_passes):
            candidates = [
                q for q in self._ordered_candidates(runnables)
                if q[2] not in auth_failed_providers
            ]
            if not candidates:
                break
            saw_retryable_transient = False

            for idx, (candidate_runnable, candidate_name, candidate_provider, candidate_scope) in enumerate(candidates):
                if candidate_provider in auth_failed_providers:
                    continue
                try:
                    result = candidate_runnable.invoke(*args, **kwargs)
                    self.last_used_provider = candidate_provider
                    self.last_used_model = candidate_name
                    return result
                except Exception as e:
                    last_exc = e
                    auth_failed = is_auth_error(e)
                    recoverable = self.is_recoverable(e)
                    transient = self.is_transient(e)
                    daily_ttl = _detect_daily_quota_cooldown(e)
                    model_missing = is_model_not_found_error(e)

                    if model_missing:
                        not_found_by_provider.setdefault(candidate_provider, set()).add(candidate_name)

                    if auth_failed:
                        auth_failed_providers.add(candidate_provider)
                        self._record_issue(candidate_provider, candidate_name, e)
                        # Look ahead for a candidate belonging to a DIFFERENT provider
                        next_other = next(
                            (c for c in candidates[idx + 1:] if c[2] not in auth_failed_providers),
                            None,
                        )
                        if next_other is not None:
                            next_provider = next_other[2]
                            logger.warning(
                                f"Provider '{candidate_provider}' API key rejected ({type(e).__name__}); "
                                f"failing over to '{next_provider}'."
                            )
                            emit_progress({
                                "type": "provider_warning",
                                "error_code": ERROR_CODE_INVALID_API_KEY,
                                "provider": candidate_provider,
                                "fallback_provider": next_provider,
                                "label": f"{pretty_provider(candidate_provider)} API key is invalid — switched to {pretty_provider(next_provider)}…",
                            })
                            emit_progress({
                                "type": "fallback",
                                "scope": "provider",
                                "from_provider": candidate_provider,
                                "to_provider": next_provider,
                                "reason": "invalid_key",
                                "label": f"{pretty_provider(candidate_provider)} API key failed — switched to {pretty_provider(next_provider)}…",
                            })
                            continue
                        _attach_error_context(e, candidate_provider, self.provider_issues)
                        raise

                    if daily_ttl is not None:
                        self._record_issue(candidate_provider, candidate_name, e)
                        _mark_model_daily_exhausted(
                            candidate_provider, candidate_name, daily_ttl, key_scope=candidate_scope
                        )
                        logger.warning(
                            f"Model '{candidate_name}' ({candidate_provider}) hit daily quota; "
                            f"skipping for {int(min(max(daily_ttl, DAILY_QUOTA_MIN_COOLDOWN), DAILY_QUOTA_MAX_COOLDOWN))}s."
                        )
                    elif transient:
                        self._record_issue(candidate_provider, candidate_name, e)
                        saw_retryable_transient = True
                        _mark_model_cooldown(candidate_provider, candidate_name, key_scope=candidate_scope)

                    # Dynamic live model discovery fallback: if ALL static models for this provider
                    # returned 404/model_not_found, query the provider's /v1/models with the user's key.
                    has_more_same_provider = any(
                        c[2] == candidate_provider for c in candidates[idx + 1:]
                    )
                    if (
                        model_missing
                        and not has_more_same_provider
                        and self._discovery_factory is not None
                        and candidate_provider not in discovered_providers
                    ):
                        discovered_providers.add(candidate_provider)
                        discovered_candidates = self._discovery_factory(
                            candidate_provider,
                            not_found_by_provider.get(candidate_provider, set()),
                            structured_schema=structured_schema,
                            structured_kwargs=structured_kwargs,
                        )
                        for disc_runnable, disc_name, disc_provider, _disc_scope in discovered_candidates:
                            try:
                                logger.warning(
                                    "Static %s models returned 404/not_found; retrying with live-discovered model '%s'",
                                    disc_provider,
                                    disc_name,
                                )
                                result = disc_runnable.invoke(*args, **kwargs)
                                self.last_used_provider = disc_provider
                                self.last_used_model = disc_name
                                return result
                            except Exception as disc_exc:
                                last_exc = disc_exc
                                if is_auth_error(disc_exc):
                                    auth_failed_providers.add(disc_provider)
                                    self._record_issue(disc_provider, disc_name, disc_exc)
                                    break
                                if self.is_transient(disc_exc):
                                    self._record_issue(disc_provider, disc_name, disc_exc)
                                    saw_retryable_transient = True

                    has_more_in_pass = any(
                        c[2] not in auth_failed_providers for c in candidates[idx + 1:]
                    )
                    if has_more_in_pass and recoverable:
                        next_candidate = next(
                            c for c in candidates[idx + 1:] if c[2] not in auth_failed_providers
                        )
                        next_name = next_candidate[1]
                        next_provider = next_candidate[2]
                        logger.warning(
                            f"Model '{candidate_name}' ({candidate_provider}) unavailable "
                            f"({type(e).__name__}: {e}), trying fallback '{next_name}' ({next_provider})..."
                        )
                        if next_provider != candidate_provider:
                            reason = "quota" if daily_ttl is not None else "busy"
                            reason_text = "at daily quota" if daily_ttl is not None else "temporarily busy"
                            emit_progress({
                                "type": "fallback",
                                "scope": "provider",
                                "from_provider": candidate_provider,
                                "to_provider": next_provider,
                                "reason": reason,
                                "label": f"{pretty_provider(candidate_provider)} is {reason_text} — switched to {pretty_provider(next_provider)}…",
                            })
                        else:
                            emit_progress({
                                "type": "fallback",
                                "scope": "model",
                                "provider": candidate_provider,
                                "label": f"Primary {pretty_provider(candidate_provider)} model busy — trying backup model…",
                            })
                        continue

                    if not recoverable:
                        _attach_error_context(e, candidate_provider, self.provider_issues)
                        raise

            if saw_retryable_transient and pass_idx < len(TRANSIENT_RETRY_BACKOFFS):
                base_wait = TRANSIENT_RETRY_BACKOFFS[pass_idx]
                wait_seconds = base_wait + random.uniform(0.2, 0.8)
                logger.warning(
                    f"All candidate models returned transient errors on pass "
                    f"{pass_idx + 1}/{total_passes}; backing off {wait_seconds:.1f}s before retry..."
                )
                emit_progress({
                    "type": "retry",
                    "label": "High AI demand — retrying shortly…",
                })
                time.sleep(wait_seconds)
                continue

            if last_exc is not None:
                _attach_error_context(last_exc, self._provider_name, self.provider_issues)
                raise last_exc

        if last_exc is not None:
            _attach_error_context(last_exc, self._provider_name, self.provider_issues)
            raise last_exc
        raise RuntimeError(f"No models available to invoke for provider {self._provider_name}")

    def invoke(
        self,
        input: Any,
        config: Optional[RunnableConfig] = None,
        **kwargs: Any,
    ) -> Any:
        if config is not None:
            return self._invoke_with_resilience(self._models, input, config=config, **kwargs)
        return self._invoke_with_resilience(self._models, input, **kwargs)

    def with_structured_output(self, schema: Any, **kwargs: Any) -> Any:
        structured_models = [m.with_structured_output(schema, **kwargs) for m in self._models]
        return _FallbackStructuredRunnable(
            parent=self,
            runnables=structured_models,
            schema=schema,
            structured_kwargs=kwargs,
        )

    def __getattr__(self, name: str) -> Any:
        return getattr(self._models[0], name)


class _FallbackStructuredRunnable(Runnable):
    """Structured-output wrapper routing invoke() through _FallbackChatModel's resilience loop."""

    def __init__(
        self,
        parent: _FallbackChatModel,
        runnables: list[Any],
        schema: Any = None,
        structured_kwargs: dict[str, Any] | None = None,
    ) -> None:
        self._parent = parent
        self._runnables = runnables
        self._schema = schema
        self._structured_kwargs = structured_kwargs or {}

    def invoke(
        self,
        input: Any,
        config: Optional[RunnableConfig] = None,
        **kwargs: Any,
    ) -> Any:
        if config is not None:
            return self._parent._invoke_with_resilience(
                self._runnables,
                input,
                config=config,
                structured_schema=self._schema,
                structured_kwargs=self._structured_kwargs,
                **kwargs,
            )
        return self._parent._invoke_with_resilience(
            self._runnables,
            input,
            structured_schema=self._schema,
            structured_kwargs=self._structured_kwargs,
            **kwargs,
        )

    @property
    def last_used_provider(self) -> str | None:
        return self._parent.last_used_provider

    @property
    def last_used_model(self) -> str | None:
        return self._parent.last_used_model

    @property
    def provider_issues(self) -> list[dict[str, Any]]:
        return self._parent.provider_issues


class LLMRouter:
    _providers: dict[str, LLMProvider] = {
        "groq": GroqProvider(),
        "openai": OpenAIProvider(),
        "claude": ClaudeProvider(),
        "gemini": GeminiProvider(),
    }

    @staticmethod
    def _call_provider_get_model(
        provider_impl: Any,
        *,
        model_name: str,
        api_key: str,
        temperature: float,
        max_tokens: int,
        max_retries: int,
        timeout: int,
        thinking_budget: Optional[int] = None,
    ) -> BaseChatModel:
        kwargs: dict[str, Any] = {
            "model_name": model_name,
            "api_key": api_key,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "max_retries": max_retries,
        }
        try:
            sig = inspect.signature(provider_impl.get_model)
            has_var_kw = any(
                p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
            )
            if "timeout" in sig.parameters or has_var_kw:
                kwargs["timeout"] = timeout
            if thinking_budget is not None and ("thinking_budget" in sig.parameters or has_var_kw):
                kwargs["thinking_budget"] = thinking_budget
        except (TypeError, ValueError):
            pass
        return provider_impl.get_model(**kwargs)

    @classmethod
    def _validate_and_prepare(cls, provider: str, api_keys: dict[str, Any]) -> tuple[str, str, LLMProvider, str]:
        provider_name = (provider or "groq").lower()
        if provider_name not in cls._providers:
            raise HTTPException(status_code=400, detail=f"Unsupported LLM provider: {provider}")

        token_key = f"{provider_name}_token"
        api_key = api_keys.get(token_key)

        if not api_key or not isinstance(api_key, str):
            raise HTTPException(status_code=400, detail=f"API key for {provider} is not configured.")

        key_scope = _api_key_scope(api_key)

        if rate_limiter.is_limited(provider_name, scope=key_scope):
            available = list(cls._providers.keys())
            alt_scopes = {
                p: _api_key_scope(api_keys.get(f"{p}_token"))
                for p in available
                if isinstance(api_keys, dict) and api_keys.get(f"{p}_token")
            }
            alt_provider = rate_limiter.get_alternative_provider(
                provider_name, available, scopes=alt_scopes
            )

            error_payload = {
                "error": "Service busy",
                "error_code": ERROR_CODE_RATE_LIMIT,
                "message": f"{pretty_provider(provider_name)} rate limit reached. Please wait a moment or switch provider.",
                "provider": provider_name,
                "retry_after_seconds": 60,
            }
            if alt_provider:
                error_payload["suggested_model"] = alt_provider
                error_payload["suggested_provider"] = alt_provider

            raise HTTPException(status_code=429, detail=error_payload)

        rate_limiter.record_request(provider_name, scope=key_scope)
        return provider_name, api_key, cls._providers[provider_name], key_scope

    @classmethod
    def _append_provider_candidates(
        cls,
        *,
        provider_name: str,
        api_key: str,
        key_scope: str,
        models_to_try: list[str],
        temperature: float,
        max_tokens: int,
        max_retries: int,
        timeout: int,
        thinking_budget: Optional[int],
        is_primary_provider: bool,
        instantiated: list[tuple[BaseChatModel, str, str, str]],
    ) -> None:
        provider_impl = cls._providers[provider_name]
        for idx, candidate in enumerate(models_to_try):
            candidate_retries = 1 if (len(models_to_try) > 1 or not is_primary_provider) else min(max_retries, 2)
            try:
                llm_instance = cls._call_provider_get_model(
                    provider_impl,
                    model_name=candidate,
                    api_key=api_key,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    max_retries=candidate_retries,
                    timeout=timeout,
                    thinking_budget=thinking_budget,
                )
                instantiated.append((llm_instance, candidate, provider_name, key_scope))
            except Exception as e:
                has_more = idx < len(models_to_try) - 1
                if (has_more or not is_primary_provider) and _FallbackChatModel.is_recoverable(e):
                    logger.warning(
                        f"Model '{candidate}' unavailable for {provider_name}, trying fallback... Error: {e}"
                    )
                    continue
                if not instantiated:
                    raise

    @classmethod
    def get_model(
        cls,
        provider: str,
        model: str | None,
        api_keys: dict[str, Any],
        temperature: float = 0.7,
        max_tokens: int = 4096,
        max_retries: int = 3,
        timeout: int = 45,
        thinking_budget: Optional[int] = None,
        enable_cross_provider_fallback: bool = True,
    ) -> Any:
        provider_name, api_key, _, primary_scope = cls._validate_and_prepare(provider, api_keys)

        primary_model = model or get_default_model(provider_name)
        models_to_try: list[str] = [primary_model] if primary_model else []
        for fb in get_fallback_models(provider_name):
            if isinstance(fb, str) and fb and fb not in models_to_try:
                models_to_try.append(fb)
        # Include any previously live-discovered working models for this user's key
        for cached_disc in get_cached_discovered_models(provider_name, primary_scope)[:2]:
            if cached_disc not in models_to_try:
                models_to_try.append(cached_disc)

        instantiated: list[tuple[BaseChatModel, str, str, str]] = []
        cls._append_provider_candidates(
            provider_name=provider_name,
            api_key=api_key,
            key_scope=primary_scope,
            models_to_try=models_to_try,
            temperature=temperature,
            max_tokens=max_tokens,
            max_retries=max_retries,
            timeout=timeout,
            thinking_budget=thinking_budget,
            is_primary_provider=True,
            instantiated=instantiated,
        )

        # Cross-provider fallback: append default + first fallback of any OTHER configured provider
        if enable_cross_provider_fallback and isinstance(api_keys, dict):
            for alt_provider in CROSS_PROVIDER_ORDER:
                if alt_provider == provider_name or alt_provider not in cls._providers:
                    continue
                alt_key = api_keys.get(f"{alt_provider}_token")
                if not alt_key or not isinstance(alt_key, str) or not alt_key.strip():
                    continue
                alt_scope = _api_key_scope(alt_key)
                if rate_limiter.is_limited(alt_provider, scope=alt_scope):
                    continue
                alt_models: list[str] = []
                alt_default = get_default_model(alt_provider)
                if alt_default:
                    alt_models.append(alt_default)
                for fb in get_fallback_models(alt_provider)[:1]:
                    if isinstance(fb, str) and fb and fb not in alt_models:
                        alt_models.append(fb)
                if alt_models:
                    cls._append_provider_candidates(
                        provider_name=alt_provider,
                        api_key=alt_key,
                        key_scope=alt_scope,
                        models_to_try=alt_models,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        max_retries=1,
                        timeout=timeout,
                        thinking_budget=thinking_budget,
                        is_primary_provider=False,
                        instantiated=instantiated,
                    )

        if not instantiated:
            raise RuntimeError(f"No models instantiated for provider {provider_name}")

        def _discovery_factory(
            failed_provider: str,
            excluded_models: set[str],
            *,
            structured_schema: Any = None,
            structured_kwargs: dict[str, Any] | None = None,
        ) -> list[tuple[Any, str, str, str]]:
            prov_key = api_keys.get(f"{failed_provider}_token") if isinstance(api_keys, dict) else None
            prov_impl = cls._providers.get(failed_provider)
            if not prov_key or not prov_impl:
                return []
            scope = _api_key_scope(prov_key)
            live_ids = discover_live_models(
                failed_provider,
                prov_key,
                key_scope=scope,
                exclude_models=excluded_models,
                max_results=2,
            )
            built: list[tuple[Any, str, str, str]] = []
            for live_id in live_ids:
                try:
                    llm_inst = cls._call_provider_get_model(
                        prov_impl,
                        model_name=live_id,
                        api_key=prov_key,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        max_retries=1,
                        timeout=timeout,
                        thinking_budget=thinking_budget,
                    )
                    runnable = (
                        llm_inst.with_structured_output(structured_schema, **(structured_kwargs or {}))
                        if structured_schema is not None
                        else llm_inst
                    )
                    built.append((runnable, live_id, failed_provider, scope))
                except Exception as exc:
                    logger.warning("Failed to instantiate discovered %s model '%s': %s", failed_provider, live_id, exc)
            return built

        if len(instantiated) == 1:
            return instantiated[0][0]

        return _FallbackChatModel(
            models=[m for m, _, _, _ in instantiated],
            model_names=[n for _, n, _, _ in instantiated],
            provider_name=provider_name,
            provider_names=[p for _, _, p, _ in instantiated],
            key_scopes=[s for _, _, _, s in instantiated],
            discovery_factory=_discovery_factory,
        )

    @classmethod
    def get_model_with_fallback(
        cls,
        provider: str,
        model: str | None,
        api_keys: dict[str, Any],
        **kwargs: Any,
    ) -> Any:
        """Try the requested model, fall back to same-provider and configured cross-provider alternatives."""
        return cls.get_model(provider=provider, model=model, api_keys=api_keys, **kwargs)
