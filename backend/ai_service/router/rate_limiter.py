import logging
import os
import time
import redis

logger = logging.getLogger(__name__)

REDIS_DOWN_CIRCUIT_SECONDS = 300.0


class RateLimiter:
    def __init__(self):
        # Fallback to localhost if not set in .env
        redis_host = os.environ.get("REDIS_HOST", "localhost")
        redis_port = int(os.environ.get("REDIS_PORT", 6379))
        # Short timeouts + 5-minute circuit breaker so offline Redis has 0ms overhead
        self.redis_client = redis.Redis(
            host=redis_host,
            port=redis_port,
            decode_responses=True,
            socket_connect_timeout=0.5,
            socket_timeout=0.5,
        )
        self._redis_down_until = 0.0

        # Hardcoded free tier limits (Loosened since we pace internally via graph delays)
        self.limits = {
            "gemini": {"rpm": 60},
            "groq": {"rpm": 60},
        }

    def _is_circuit_open(self) -> bool:
        return time.monotonic() < getattr(self, "_redis_down_until", 0.0)

    def _trip_circuit(self, err: Exception) -> None:
        if not self._is_circuit_open():
            logger.warning(
                f"Redis unavailable in RateLimiter ({err}); failing open for "
                f"{int(REDIS_DOWN_CIRCUIT_SECONDS)}s."
            )
        self._redis_down_until = time.monotonic() + REDIS_DOWN_CIRCUIT_SECONDS

    @staticmethod
    def _scoped_key(prefix: str, provider: str, scope: str | None = None) -> str:
        if scope:
            return f"{prefix}:{provider}:{scope}"
        return f"{prefix}:{provider}"

    def is_limited(self, provider: str, scope: str | None = None) -> bool:
        """Returns True if the provider (for the given API-key scope) is currently rate limited."""
        if self._is_circuit_open():
            return False
        try:
            cooldown_key = self._scoped_key("rate_limit:cooldown", provider, scope)
            if self.redis_client.exists(cooldown_key):
                return True

            rpm_key = self._scoped_key("rate_limit:rpm", provider, scope)
            current_reqs = self.redis_client.get(rpm_key)
            limit = self.limits.get(provider, {}).get("rpm", 30)

            if current_reqs and int(current_reqs) >= limit:
                return True

            return False
        except redis.RedisError as err:
            self._trip_circuit(err)
            return False

    def record_request(self, provider: str, scope: str | None = None):
        """Record that a request was made, to track RPM per API-key scope."""
        if self._is_circuit_open():
            return
        try:
            rpm_key = self._scoped_key("rate_limit:rpm", provider, scope)
            pipe = self.redis_client.pipeline()
            pipe.incr(rpm_key)
            pipe.execute()

            if self.redis_client.ttl(rpm_key) == -1:
                self.redis_client.expire(rpm_key, 60)
        except redis.RedisError as err:
            self._trip_circuit(err)

    def set_cooldown(self, provider: str, seconds: int, scope: str | None = None):
        """Set a hard cooldown for a provider (scoped to API key when provided)."""
        if self._is_circuit_open():
            return
        try:
            cooldown_key = self._scoped_key("rate_limit:cooldown", provider, scope)
            self.redis_client.setex(cooldown_key, max(1, seconds), "1")
        except redis.RedisError as err:
            self._trip_circuit(err)

    def get_alternative_provider(
        self,
        current_provider: str,
        available_providers: list,
        scopes: dict[str, str] | None = None,
    ) -> str:
        """Returns an alternative provider that is not rate limited."""
        for provider in available_providers:
            if provider != current_provider:
                alt_scope = scopes.get(provider) if scopes else None
                if not self.is_limited(provider, scope=alt_scope):
                    return provider
        return None


rate_limiter = RateLimiter()
