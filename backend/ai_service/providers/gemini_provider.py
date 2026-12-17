from typing import List, Dict, Any, Optional
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI
from interfaces.llm_provider import LLMProvider
from providers.model_registry import get_default_model, get_available_models as registry_models


class GeminiProvider(LLMProvider):
    def get_model(
        self,
        model_name: str,
        api_key: str,
        temperature: float = 0.7,
        max_tokens: int = 4096,
        max_retries: int = 3,
        timeout: int = 45,
        thinking_budget: Optional[int] = None,
    ) -> BaseChatModel:
        if not model_name:
            model_name = get_default_model("gemini")

        kwargs: Dict[str, Any] = {
            "model": model_name,
            "google_api_key": api_key,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "max_retries": max_retries,
            "timeout": timeout,
        }
        # Cap/disable dynamic thinking on non-lite Flash/Pro models to prevent 60-90s stalls
        if thinking_budget is not None and "lite" not in model_name.lower():
            kwargs["thinking_budget"] = thinking_budget

        return ChatGoogleGenerativeAI(**kwargs)

    def get_available_models(self) -> List[Dict[str, Any]]:
        return registry_models("gemini")
