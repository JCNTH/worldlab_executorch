"""Pydantic request models — aligned with WorldLabs API docs."""

from pydantic import BaseModel, field_validator
from typing import Optional, Literal

# Docs-correct model name strings
WorldLabsModel = Literal["Marble 0.1-mini", "Marble 0.1-plus"]


class GenerateWorldRequest(BaseModel):
    """Body for POST /worlds — trigger WorldLabs generation."""
    display_name: Optional[str] = None
    input_type: Literal["image", "text"] = "image"

    # For input_type="image": provide exactly one of these
    image_uri: Optional[str] = None        # public image URL (source=uri)
    media_asset_id: Optional[str] = None   # from /upload/image (source=media_asset)

    # Optional text alongside image, or required for input_type="text"
    text_prompt: Optional[str] = None

    model_version: WorldLabsModel = "Marble 0.1-mini"
    seed: Optional[int] = None

    @field_validator("image_uri")
    @classmethod
    def validate_image_uri(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.startswith(("http://", "https://")):
            raise ValueError("image_uri must be an http or https URL")
        return v


class PrepareUploadRequest(BaseModel):
    filename: str
    content_type: str
