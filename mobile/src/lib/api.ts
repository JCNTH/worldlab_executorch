/**
 * Mobile API client — mirrors the web frontend's lib/api.ts.
 * Points to the same FastAPI backend on local network.
 *
 * ExecuTorch SAM 2 integration:
 *   sam2.encodeImage()  — runs the image encoder once, caches embeddings (~200ms)
 *   sam2.decodeMask()   — runs mask decoder on a tap point (~10ms, uses cached embeddings)
 *   sam2.applyMask()    — composites mask onto image, produces transparent-background PNG
 *
 * The encoder/decoder split is intentional: encode once per photo, decode
 * fast on every user tap so re-tapping feels instant.
 */

import { NativeModules } from "react-native";
import * as FileSystem from "expo-file-system";

// Set EXPO_PUBLIC_API_BASE in mobile/.env to your machine's LAN IP.
// e.g. EXPO_PUBLIC_API_BASE=http://192.168.1.42:8024
const BASE = process.env.EXPO_PUBLIC_API_BASE ?? "http://localhost:8024";

// ── Types ────────────────────────────────────────────────────────────────────

export interface World {
  id: number;
  name: string;
  status: "pending" | "processing" | "complete" | "failed";
  thumbnail_url: string | null;
  model_version: string;
  input_type: string;
  created_at: string;
}

export interface GenerateRequest {
  display_name?: string;
  input_type: "image" | "text";
  image_uri?: string;
  media_asset_id?: string;
  text_prompt?: string;
  model_version?: "Marble 0.1-mini" | "Marble 0.1-plus";
  seed?: number;
}

// ── World presets ─────────────────────────────────────────────────────────────
// Each preset is a rich text_prompt that Marble uses alongside the subject cutout
// to generate a thematically coherent 3D world around the person.

export interface WorldPreset {
  id: string;
  label: string;
  emoji: string;
  prompt: string;
}

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: "cyberpunk",
    label: "Cyberpunk",
    emoji: "🌆",
    prompt:
      "Neon-lit cyberpunk alleyway in Neo-Tokyo 2099, rain-slicked streets, holographic advertisements in Japanese, flying vehicles overhead, dense urban canyon, atmospheric fog",
  },
  {
    id: "fantasy",
    label: "Fantasy Forest",
    emoji: "🌲",
    prompt:
      "Ancient enchanted forest with bioluminescent mushrooms, soft golden light filtering through towering oaks, fairy lights drifting in the air, mossy stone ruins, ethereal mist",
  },
  {
    id: "space",
    label: "Deep Space",
    emoji: "🚀",
    prompt:
      "Observation deck of a deep-space station, Earth visible through a curved panoramic window, stars and a nebula painting the background, zero-gravity ambient lighting, sleek futuristic architecture",
  },
  {
    id: "underwater",
    label: "Underwater",
    emoji: "🐠",
    prompt:
      "Sunlit coral reef 20 meters below the surface, shafts of turquoise light filtering down, tropical fish, sea turtles, waving sea fans, warm clear Caribbean water",
  },
  {
    id: "ancient-rome",
    label: "Ancient Rome",
    emoji: "🏛️",
    prompt:
      "Grand marble-columned forum of ancient Rome at golden hour, toga-clad citizens, bronze statues, triumphal arch in the distance, warm Mediterranean sunlight",
  },
  {
    id: "arctic",
    label: "Arctic Aurora",
    emoji: "🌌",
    prompt:
      "Vast Arctic tundra at night under a blazing aurora borealis, snow-covered mountains on the horizon, frozen lake reflecting green and violet light, deep silence",
  },
  {
    id: "futuristic",
    label: "Mega City",
    emoji: "🏙️",
    prompt:
      "Gleaming future megacity, sky bridges connecting glass towers, vertical gardens, clean white architecture, warm afternoon sunlight, distant monorails, clear blue sky",
  },
  {
    id: "desert",
    label: "Desert Oasis",
    emoji: "🌴",
    prompt:
      "Lush desert oasis at sunset, palm trees surrounding a turquoise spring, ancient sandstone ruins, warm amber light, distant sand dunes turning gold",
  },
];

// ── REST API client ──────────────────────────────────────────────────────────

export const api = {
  async listWorlds(): Promise<World[]> {
    const r = await fetch(`${BASE}/worlds`);
    const data = await r.json();
    return data.worlds ?? [];
  },

  async getWorld(id: number): Promise<World> {
    const r = await fetch(`${BASE}/worlds/${id}`);
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },

  /**
   * Upload the segmented PNG cutout to the backend.
   * Returns media_asset_id for use in createWorld.
   */
  async uploadSegment(uri: string): Promise<{ media_asset_id: string }> {
    const filename = `segment_${Date.now()}.png`;
    const formData = new FormData();
    formData.append("file", {
      uri,
      name: filename,
      type: "image/png",
    } as unknown as Blob);

    // Do NOT set Content-Type manually — React Native must auto-generate the
    // multipart boundary. A manually set header without boundary breaks parsing.
    const r = await fetch(`${BASE}/upload/image`, {
      method: "POST",
      body: formData,
    });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },

  /**
   * Upload a raw photo to the backend.
   * Returns media_asset_id (the signed WorldLabs asset UUID).
   */
  async uploadPhoto(uri: string, filename: string): Promise<{ media_asset_id: string }> {
    const formData = new FormData();
    formData.append("file", {
      uri,
      name: filename,
      type: "image/jpeg",
    } as unknown as Blob);

    // Do NOT set Content-Type manually — let React Native add the boundary.
    const r = await fetch(`${BASE}/upload/image`, {
      method: "POST",
      body: formData,
    });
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
};

// ── ExecuTorch SAM 2 module ──────────────────────────────────────────────────
//
// The native Swift module (ExecuTorchSAM2Module) wraps the SAM 2 model
// split across two .pte files:
//   sam2_image_encoder.pte  — ViT-based encoder, runs once per photo
//   sam2_mask_decoder.pte   — lightweight decoder, runs per tap point
//
// Production: NativeModules.ExecuTorchSAM2 bridges to the Swift class.
// Stub: returns the original image unchanged so the rest of the flow works.

const ExecuTorchSAM2 = NativeModules.ExecuTorchSAM2 as {
  encodeImage: (uri: string) => Promise<void>;
  decodeMask:  (pointX: number, pointY: number) => Promise<string>;  // returns mask PNG base64
  applyMask:   (imageUri: string, maskBase64: string) => Promise<string>;  // returns cutout file:// URI
} | undefined;

export const sam2 = {
  /**
   * Run the SAM 2 image encoder on the photo.
   * Embeddings are cached inside the native module — call once per photo.
   * Production: ~200ms on iPhone 15 Neural Engine (ANE via ExecuTorch CoreML backend).
   */
  async encodeImage(uri: string): Promise<void> {
    if (ExecuTorchSAM2) {
      await ExecuTorchSAM2.encodeImage(uri);
    } else {
      // Stub: simulate encoding delay
      console.log("[SAM2] Stub — encoding image:", uri);
      await new Promise(r => setTimeout(r, 400));
    }
  },

  /**
   * Run the mask decoder for a normalised tap point (x, y in 0-1 range).
   * Returns the mask as a base64-encoded PNG string.
   * Production: ~10ms (uses cached encoder embeddings).
   */
  async decodeMask(pointX: number, pointY: number): Promise<string> {
    if (ExecuTorchSAM2) {
      return ExecuTorchSAM2.decodeMask(pointX, pointY);
    }
    // Stub: simulate fast decode
    console.log("[SAM2] Stub — decoding mask at:", pointX, pointY);
    await new Promise(r => setTimeout(r, 150));
    return "stub_mask";
  },

  /**
   * Composite the mask onto the source image, zeroing out background pixels.
   * Writes the result to a temp file:// path and returns the URI.
   * Production: done in Swift with Core Graphics (fast, no round-trip to JS).
   */
  async applyMask(imageUri: string, maskBase64: string): Promise<string> {
    if (ExecuTorchSAM2) {
      return ExecuTorchSAM2.applyMask(imageUri, maskBase64);
    }
    // Stub: just return the original image (no real masking)
    console.log("[SAM2] Stub — applying mask (passthrough)");
    return imageUri;
  },
};

/**
 * Legacy: ExecuTorch depth estimation stub (kept for CameraScreen compatibility).
 */
export async function processWithExecuTorch(imageUri: string): Promise<string> {
  console.log("[ExecuTorch] Stub — returning raw image:", imageUri);
  return imageUri;
}
