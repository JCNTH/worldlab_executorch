"""Health check endpoint."""

import os
from fastapi import APIRouter

router = APIRouter()


@router.get("/health")
async def health():
    return {
        "status": "ok",
        "worldlabs_key_set": bool(os.environ.get("WORLDLABS_API_KEY")),
    }
