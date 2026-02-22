"""
WorldLabs Marble API client — corrected to match the official API docs.
Docs: https://docs.worldlabs.ai/api

Key facts from docs:
  • POST /marble/v1/worlds:generate — uses world_prompt nesting
  • Model names: "Marble 0.1-mini" | "Marble 0.1-plus"  (capital M, space)
  • Image via URL:    world_prompt.image_prompt.source = "uri"
  • Image via upload: world_prompt.image_prompt.source = "media_asset" + media_asset_id
  • Splat URLs: assets.splats.spz_urls is a DICT {"100k": ..., "500k": ..., "full_res": ...}
  • Panorama: assets.imagery.pano_url
  • Thumbnail: assets.thumbnail_url  (top-level in assets)
  • Operation ID: UUID string (not "operations/xyz" prefix)
  • Polling: GET /marble/v1/operations/{operation_id} → { done: bool, response: {...} }
"""

import asyncio
import os
from typing import Optional

import httpx

WORLDLABS_BASE = "https://api.worldlabs.ai"

# Docs-correct model name strings
MODEL_MINI = "Marble 0.1-mini"
MODEL_PLUS = "Marble 0.1-plus"


class WorldLabsClient:
    def __init__(self, api_key: Optional[str] = None):
        self.api_key = api_key or os.environ.get("WORLDLABS_API_KEY", "")
        self._headers = {
            "WLT-Api-Key": self.api_key,
            "Content-Type": "application/json",
        }

    # ── Media asset upload (two-step) ─────────────────────────────────────────

    async def prepare_upload(self, filename: str, content_type: str) -> dict:
        """
        POST /marble/v1/media-assets:prepare_upload
        Returns: { media_asset: { media_asset_id, ... }, upload_info: { upload_url, ... } }

        API fields (updated 2026):
          file_name: str          — the filename (NOT "filename")
          kind: "image" | "video" — media kind (NOT content_type)
        """
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(
                f"{WORLDLABS_BASE}/marble/v1/media-assets:prepare_upload",
                headers=self._headers,
                json={"file_name": filename, "kind": "image"},
            )
            r.raise_for_status()
            data = r.json()
            # Normalise response to flat dict for callers
            return {
                "upload_url": data["upload_info"]["upload_url"],
                "media_asset_id": data["media_asset"]["media_asset_id"],
                "required_headers": data["upload_info"].get("required_headers", {}),
            }

    async def upload_bytes(self, upload_url: str, data: bytes, content_type: str,
                           required_headers: dict | None = None) -> None:
        """PUT file bytes to the signed GCS URL (no auth header required)."""
        headers = {"Content-Type": content_type}
        if required_headers:
            headers.update(required_headers)
        async with httpx.AsyncClient(timeout=120) as c:
            r = await c.put(upload_url, content=data, headers=headers)
            r.raise_for_status()

    # ── World generation ──────────────────────────────────────────────────────

    async def generate_world(
        self,
        *,
        display_name: str = "World",
        input_type: str,
        image_uri: Optional[str] = None,       # public URL — source=uri
        media_asset_id: Optional[str] = None,  # from prepare_upload — source=media_asset
        text_prompt: Optional[str] = None,
        model_version: str = MODEL_PLUS,
        seed: Optional[int] = None,
    ) -> dict:
        """
        POST /marble/v1/worlds:generate
        Returns an operation dict: { name: "<uuid>", done: false }

        Exact request schema per docs:
        {
          "display_name": "...",
          "model": "Marble 0.1-mini",
          "world_prompt": {
            "type": "text" | "image",
            "text_prompt": "...",        // optional, any type
            "image_prompt": {            // only when type=image
              "source": "uri" | "media_asset",
              "uri": "...",              // when source=uri
              "media_asset_id": "..."    // when source=media_asset
            }
          }
        }
        """
        world_prompt: dict = {"type": input_type}

        if input_type == "image":
            if media_asset_id:
                world_prompt["image_prompt"] = {
                    "source": "media_asset",
                    "media_asset_id": media_asset_id,
                }
            elif image_uri:
                world_prompt["image_prompt"] = {
                    "source": "uri",
                    "uri": image_uri,
                }
            else:
                raise ValueError("image input requires either image_uri or media_asset_id")
            if text_prompt:
                world_prompt["text_prompt"] = text_prompt

        elif input_type == "text":
            if not text_prompt:
                raise ValueError("text input requires text_prompt")
            world_prompt["text_prompt"] = text_prompt

        else:
            raise ValueError(f"Unsupported input_type: '{input_type}'")

        body: dict = {
            "display_name": display_name,
            "model": model_version,
            "world_prompt": world_prompt,
        }
        if seed is not None:
            body["seed"] = seed

        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.post(
                f"{WORLDLABS_BASE}/marble/v1/worlds:generate",
                headers=self._headers,
                json=body,
            )
            r.raise_for_status()
            return r.json()

    # ── Operation polling ─────────────────────────────────────────────────────

    async def get_operation(self, operation_id: str) -> dict:
        """GET /marble/v1/operations/{operation_id} → { done: bool, response: {...} }"""
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.get(
                f"{WORLDLABS_BASE}/marble/v1/operations/{operation_id}",
                headers=self._headers,
            )
            r.raise_for_status()
            return r.json()

    async def wait_for_completion(
        self,
        operation_id: str,
        poll_interval: float = 8.0,
        max_wait: float = 600.0,
    ) -> dict:
        """Poll until done:true. Marble 0.1-mini ~35s, Marble 0.1-plus ~5min.

        Transient network errors (timeouts, connection resets) are caught per-poll
        so a single blip doesn't permanently fail a long-running generation.
        """
        elapsed = 0.0
        while elapsed < max_wait:
            try:
                op = await self.get_operation(operation_id)
                if op.get("done"):
                    return op
            except (httpx.TransportError, httpx.TimeoutException):
                pass  # transient — keep polling
            await asyncio.sleep(poll_interval)
            elapsed += poll_interval
        raise TimeoutError(f"Operation {operation_id} timed out after {max_wait}s")

    # ── Asset extraction ──────────────────────────────────────────────────────

    @staticmethod
    def extract_assets(operation_result: dict) -> dict:
        """
        Parse the completed operation into a flat asset dict.

        Docs response shape (operation.response):
        {
          "id": "<uuid>",
          "display_name": "...",
          "assets": {
            "caption": "...",
            "thumbnail_url": "<url>",
            "splats": {
              "spz_urls": {
                "100k": "<url>",     // NOTE: dict, not array
                "500k": "<url>",
                "full_res": "<url>"
              }
            },
            "mesh": { "collider_mesh_url": "<url>" },
            "imagery": { "pano_url": "<url>" }
          }
        }
        """
        # operation.response is the world object
        world = operation_result.get("response", {})
        assets_raw = world.get("assets", {})
        out: dict = {}

        # Splat URLs — dict with 100k/500k/full_res keys (not an array)
        spz = assets_raw.get("splats", {}).get("spz_urls", {})
        for key_in, key_out in [("100k", "splat_100k"), ("500k", "splat_500k"), ("full_res", "splat_full")]:
            url = spz.get(key_in)
            if url:
                out[key_out] = url

        # Collider mesh
        mesh_url = assets_raw.get("mesh", {}).get("collider_mesh_url")
        if mesh_url:
            out["mesh_glb"] = mesh_url

        # Panorama
        pano_url = assets_raw.get("imagery", {}).get("pano_url")
        if pano_url:
            out["panorama"] = pano_url

        # Thumbnail — top-level in assets (not nested)
        thumb_url = assets_raw.get("thumbnail_url")
        if thumb_url:
            out["thumbnail"] = thumb_url

        return out


# Module-level singleton
worldlabs = WorldLabsClient()
