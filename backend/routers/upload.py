"""
Upload router — docs-aligned two-step upload flow.

Per WorldLabs docs:
  1. POST /marble/v1/media-assets:prepare_upload → { upload_url, media_asset_id }
  2. PUT to upload_url with file bytes
  3. Use media_asset_id in world_prompt.image_prompt.source=media_asset

The /upload/image endpoint combines both steps and returns media_asset_id
so the frontend can pass it to POST /worlds.
"""

from fastapi import APIRouter, File, HTTPException, UploadFile
from models.requests import PrepareUploadRequest
from services.worldlabs import worldlabs

router = APIRouter()


@router.post("/prepare")
async def prepare_upload(req: PrepareUploadRequest):
    """Get a signed upload URL + media_asset_id from WorldLabs."""
    try:
        result = await worldlabs.prepare_upload(req.filename, req.content_type)
        return {
            "upload_url": result["upload_url"],
            "media_asset_id": result["media_asset_id"],
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.post("/image")
async def upload_image(file: UploadFile = File(...)):
    """
    Accept multipart upload, push to WorldLabs via signed URL.
    Returns media_asset_id for use in POST /worlds.
    """
    allowed = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed:
        raise HTTPException(status_code=415, detail=f"Unsupported type: {file.content_type}")

    data = await file.read()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB")

    # Validate actual file magic bytes — client-supplied Content-Type is not trustworthy
    is_jpeg = data[:3] == b"\xff\xd8\xff"
    is_png  = data[:8] == b"\x89PNG\r\n\x1a\n"
    is_webp = data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if not (is_jpeg or is_png or is_webp):
        raise HTTPException(status_code=415, detail="File content does not match an allowed image type")

    # Correct the content_type based on actual magic bytes (client header may be wrong)
    actual_type = "image/jpeg" if is_jpeg else "image/png" if is_png else "image/webp"

    try:
        prep = await worldlabs.prepare_upload(file.filename or "upload.jpg", actual_type)
        await worldlabs.upload_bytes(
            prep["upload_url"], data, actual_type,
            required_headers=prep.get("required_headers"),
        )
        return {"media_asset_id": prep["media_asset_id"]}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))
