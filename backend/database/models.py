"""
SQLModel table definitions for WorldGen.
Mirrors the isaacgym backend's models/ pattern.
"""

from datetime import datetime, timezone
from typing import Optional, List
from sqlmodel import Field, SQLModel, Relationship


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class World(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    input_type: str                    # "image" | "text" | "video" | "multi_image"
    input_url: Optional[str] = None
    prompt: Optional[str] = None
    model_version: str = "Marble 0.1-mini"   # or "Marble 0.1-plus"
    operation_id: Optional[str] = None       # WorldLabs async operation ID
    world_resource_name: Optional[str] = None
    status: str = "pending"            # pending | processing | complete | failed
    error: Optional[str] = None
    thumbnail_url: Optional[str] = None
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)

    assets: List["WorldAsset"] = Relationship(back_populates="world")


class WorldAsset(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    world_id: int = Field(foreign_key="world.id")
    # splat_100k | splat_500k | splat_full | mesh_glb | panorama | thumbnail
    asset_type: str
    url: str
    local_path: Optional[str] = None

    world: Optional[World] = Relationship(back_populates="assets")
