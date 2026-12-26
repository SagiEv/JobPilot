from pydantic import BaseModel, Field
from typing import Optional, List, Dict

class JobClassificationRequest(BaseModel):
    title: str
    company: str
    location: Optional[str] = ""
    url: str
    description: str
    groq_api_key: Optional[str] = None
    api_keys: Optional[Dict[str, Optional[str]]] = None
    provider: Optional[str] = None
    model: Optional[str] = None
    target_keywords: List[str] = Field(default_factory=list)
    exclude_keywords: List[str] = Field(default_factory=list)

class JobClassificationResponse(BaseModel):
    is_relevant: bool
    category: Optional[str] = None
    seniority: Optional[str] = None
    reason: Optional[str] = None
