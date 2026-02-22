"""Pydantic response models for FastAPI endpoints."""

from pydantic import BaseModel
from typing import Optional, List, Dict


class HealthResponse(BaseModel):
    status: str
    worldlabs_key_set: bool


class AssetInfo(BaseModel):
    id: int
    asset_type: str
    url: str
    local_path: Optional[str] = None


class WorldResponse(BaseModel):
    id: int
    name: str
    input_type: str
    status: str
    model_version: str
    thumbnail_url: Optional[str] = None
    created_at: str
    assets: List[AssetInfo] = []


class WorldListResponse(BaseModel):
    worlds: List[WorldResponse]


class UploadPrepareResponse(BaseModel):
    upload_url: str
    media_asset_id: str  # the asset ID returned by WorldLabs prepare_upload
