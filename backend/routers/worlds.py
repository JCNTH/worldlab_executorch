"""
Worlds router — docs-aligned with WorldLabs Marble API.
https://docs.worldlabs.ai/api

Key alignment points:
  • operation_id is a UUID (not "operations/<name>") — stored directly
  • generate_world uses the world_prompt nesting required by docs
  • extract_assets handles dict-format spz_urls {"100k":..., "500k":..., "full_res":...}
  • thumbnail_url is at assets.thumbnail_url (top-level in assets)
"""

import asyncio
import json
from datetime import datetime, timezone
from typing import AsyncGenerator


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlmodel import Session, select

from database.models import World, WorldAsset
from database.session import engine, get_session
from models.requests import GenerateWorldRequest
from services.worldlabs import worldlabs

router = APIRouter()


# ── Background polling ────────────────────────────────────────────────────────

async def _poll_and_persist(world_id: int, operation_id: str) -> None:
    """Poll WorldLabs until done, writing live progress into world.error for the SSE stream."""
    if not operation_id:
        from sqlmodel import Session as S
        with S(engine) as session:
            w = session.get(World, world_id)
            if w:
                w.status = "failed"
                w.error = "No operation ID returned from WorldLabs API"
                w.updated_at = _now()
                session.add(w)
                session.commit()
        return

    poll_interval = 8.0
    max_wait      = 600.0
    elapsed       = 0.0

    while elapsed < max_wait:
        try:
            op = await worldlabs.get_operation(operation_id)
        except Exception as exc:
            await asyncio.sleep(poll_interval)
            elapsed += poll_interval
            continue

        # Write live progress message so the SSE stream can surface it
        progress_desc = (
            op.get("metadata", {}) or {}
        ).get("progress", {}).get("description", "Generating…")

        from sqlmodel import Session as S
        if op.get("done"):
            with S(engine) as session:
                world = session.get(World, world_id)
                if not world:
                    return
                if op.get("error"):
                    world.status = "failed"
                    world.error  = json.dumps(op["error"])
                else:
                    assets = worldlabs.extract_assets(op)
                    world.status       = "complete"
                    world.error        = None      # clear progress message
                    world.thumbnail_url = assets.get("thumbnail")
                    world.world_resource_name = op.get("response", {}).get("id")
                    for atype, url in assets.items():
                        if atype != "thumbnail":
                            session.add(WorldAsset(world_id=world_id, asset_type=atype, url=url))
                world.updated_at = _now()
                session.add(world)
                session.commit()
            return
        else:
            # Persist progress description for the SSE stream to surface
            with S(engine) as session:
                world = session.get(World, world_id)
                if world and world.status == "processing":
                    world.error      = progress_desc   # reused as progress msg while processing
                    world.updated_at = _now()
                    session.add(world)
                    session.commit()

        await asyncio.sleep(poll_interval)
        elapsed += poll_interval

    # Timeout
    from sqlmodel import Session as S
    with S(engine) as session:
        world = session.get(World, world_id)
        if world:
            world.status     = "failed"
            world.error      = f"Operation timed out after {max_wait}s"
            world.updated_at = _now()
            session.add(world)
            session.commit()


# ── Routes ────────────────────────────────────────────────────────────────────

@router.get("")
async def list_worlds(session: Session = Depends(get_session)):
    worlds = session.exec(select(World).order_by(World.created_at.desc())).all()
    result = []
    for w in worlds:
        assets = session.exec(select(WorldAsset).where(WorldAsset.world_id == w.id)).all()
        result.append({
            **w.model_dump(),
            "created_at": w.created_at.isoformat(),
            "updated_at": w.updated_at.isoformat(),
            "assets": [a.model_dump() for a in assets],
        })
    return {"worlds": result}


@router.post("")
async def create_world(
    req: GenerateWorldRequest,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
):
    world = World(
        name=req.display_name or f"World {_now().strftime('%H:%M:%S')}",
        input_type=req.input_type,
        input_url=req.image_uri,
        prompt=req.text_prompt,
        model_version=req.model_version,
        status="processing",
    )
    session.add(world)
    session.commit()
    session.refresh(world)

    try:
        op = await worldlabs.generate_world(
            display_name=world.name,
            input_type=req.input_type,
            image_uri=req.image_uri,
            media_asset_id=req.media_asset_id,
            text_prompt=req.text_prompt,
            model_version=req.model_version,
            seed=req.seed,
        )
        # API returns { "operation_id": "<uuid>", ... }
        world.operation_id = op.get("operation_id") or op.get("name") or op.get("id") or ""
        session.add(world)
        session.commit()
        session.refresh(world)

        background_tasks.add_task(_poll_and_persist, world.id, world.operation_id)

    except Exception as exc:
        world.status = "failed"
        world.error = str(exc)
        session.add(world)
        session.commit()
        raise HTTPException(status_code=502, detail=str(exc))

    return {**world.model_dump(), "created_at": world.created_at.isoformat(), "updated_at": world.updated_at.isoformat()}


@router.get("/{world_id}")
async def get_world(world_id: int, session: Session = Depends(get_session)):
    world = session.get(World, world_id)
    if not world:
        raise HTTPException(status_code=404, detail="World not found")
    assets = session.exec(select(WorldAsset).where(WorldAsset.world_id == world_id)).all()
    return {
        **world.model_dump(),
        "created_at": world.created_at.isoformat(),
        "updated_at": world.updated_at.isoformat(),
        "assets": [a.model_dump() for a in assets],
    }


@router.get("/{world_id}/stream")
async def stream_world_status(world_id: int):
    """SSE: emit status every 3s until complete/failed.

    Opens a fresh short-lived session per iteration so the SQLite connection
    is released during the sleep — prevents write contention with the background
    polling task that commits world updates.
    """
    async def _events() -> AsyncGenerator[str, None]:
        from sqlmodel import Session as S
        while True:
            with S(engine) as s:
                w = s.get(World, world_id)
                if not w:
                    yield f"data: {json.dumps({'type': 'error', 'message': 'not found'})}\n\n"
                    return
                assets = s.exec(select(WorldAsset).where(WorldAsset.world_id == world_id)).all()
                # While processing, w.error holds the live progress description
                progress_msg = w.error if w.status in ("processing", "pending") else None
                payload = json.dumps({
                    "type": "status",
                    "status": w.status,
                    "id": w.id,
                    "thumbnail_url": w.thumbnail_url,
                    "progress_msg": progress_msg,
                    "error": w.error if w.status == "failed" else None,
                    "assets": [a.model_dump() for a in assets],
                })
                done = w.status in ("complete", "failed")
            yield f"data: {payload}\n\n"
            if done:
                break
            await asyncio.sleep(3)

    return StreamingResponse(_events(), media_type="text/event-stream")


@router.delete("/{world_id}")
async def delete_world(world_id: int, session: Session = Depends(get_session)):
    world = session.get(World, world_id)
    if not world:
        raise HTTPException(status_code=404, detail="World not found")
    for a in session.exec(select(WorldAsset).where(WorldAsset.world_id == world_id)).all():
        session.delete(a)
    session.delete(world)
    session.commit()
    return {"status": "deleted", "id": world_id}
