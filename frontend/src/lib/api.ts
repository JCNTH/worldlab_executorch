/**
 * Frontend API client — aligned with the corrected WorldLabs API schema.
 *
 * Key WorldLabs facts:
 *   - Model names: "Marble 0.1-mini" | "Marble 0.1-plus"  (capital M, space)
 *   - Upload returns media_asset_id (UUID), not a URL
 *   - POST /worlds uses display_name + input_type + media_asset_id | image_uri | text_prompt
 */

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8024";

export type WorldLabsModel = "Marble 0.1-mini" | "Marble 0.1-plus";

export interface WorldAsset {
  id: number;
  world_id: number;
  asset_type: "splat_100k" | "splat_500k" | "splat_full" | "mesh_glb" | "panorama" | string;
  url: string;
  local_path: string | null;
}

export interface World {
  id: number;
  name: string;
  input_type: "image" | "text";
  input_url: string | null;
  prompt: string | null;
  model_version: WorldLabsModel;
  operation_id: string | null;
  status: "pending" | "processing" | "complete" | "failed";
  error: string | null;
  thumbnail_url: string | null;
  created_at: string;
  updated_at: string;
  assets?: WorldAsset[];
}

export interface GenerateRequest {
  display_name?: string;
  input_type: "image" | "text";
  image_uri?: string;         // public URL for image or video
  media_asset_id?: string;    // from /upload/image
  text_prompt?: string;
  model_version?: WorldLabsModel;
  seed?: number;              // optional reproducibility seed
}

export const api = {
  async getHealth() {
    const r = await fetch(`${BASE}/health`);
    if (!r.ok) throw new Error(`Health check failed: ${r.status}`);
    return r.json();
  },

  async listWorlds(): Promise<{ worlds: World[] }> {
    const r = await fetch(`${BASE}/worlds`);
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },

  async getWorld(id: number): Promise<World> {
    const r = await fetch(`${BASE}/worlds/${id}`);
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },

  async createWorld(req: GenerateRequest): Promise<World> {
    const r = await fetch(`${BASE}/worlds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },

  async deleteWorld(id: number): Promise<void> {
    const r = await fetch(`${BASE}/worlds/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(await r.text());
  },

  /**
   * Upload an image file — returns media_asset_id (UUID).
   * Per WorldLabs docs: the two-step signed-URL upload flow.
   * The returned media_asset_id is passed to createWorld as media_asset_id.
   */
  async uploadImage(file: File): Promise<{ media_asset_id: string }> {
    const form = new FormData();
    form.append("file", file);
    const r = await fetch(`${BASE}/upload/image`, { method: "POST", body: form });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
};
