"""
Lightweight, non-blocking per-thread progress event bus for streaming live status
(stages + provider/model fallbacks) without changing internal agent signatures.
"""
from contextvars import ContextVar, Token
from typing import Any, Callable, Optional

_PROGRESS_EMITTER: ContextVar[Optional[Callable[[dict[str, Any]], None]]] = ContextVar(
    "jobpilot_progress_emitter",
    default=None,
)

PROVIDER_LABELS = {
    "gemini": "Gemini",
    "groq": "Groq",
    "openai": "OpenAI",
    "claude": "Claude",
}


def pretty_provider(provider: str | None) -> str:
    if not provider:
        return "AI"
    return PROVIDER_LABELS.get(provider.lower(), provider.capitalize())


def set_progress_emitter(emitter: Optional[Callable[[dict[str, Any]], None]]) -> Token:
    return _PROGRESS_EMITTER.set(emitter)


def reset_progress_emitter(token: Token) -> None:
    _PROGRESS_EMITTER.reset(token)


def emit_progress(event: dict[str, Any]) -> None:
    """Fire-and-forget non-blocking emit; safe no-op when no stream listener is bound."""
    emitter = _PROGRESS_EMITTER.get()
    if emitter is None:
        return
    try:
        emitter(event)
    except Exception:
        # Progress reporting must never interrupt or slow down AI execution
        pass
