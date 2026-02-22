/**
 * Mobile API client — mirrors the web frontend's lib/api.ts.
 * Points to the same FastAPI backend on local network.
 *
 * SAM2 segmentation integration:
 *   SAM2 native module handles image encoding + mask decoding via CoreML.
 *   ImageMasker applies the binary mask to produce a transparent-background cutout PNG.
 */

import { NativeModules } from "react-native";
import * as FileSystem from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";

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

// ── Dynamic preset (AI-generated via SmolLM2) ───────────────────────────────

export interface DynamicWorldPreset extends WorldPreset {
  source: "hardcoded" | "ai";
}

// ── On-device model config ──────────────────────────────────────────────────

export const MODEL_CONFIG = {
  /** SSD-MobileNet: minimum confidence to accept a "person" detection */
  PERSON_DETECTION_THRESHOLD: 0.4,
  /** Whisper: audio sample rate in Hz */
  WHISPER_SAMPLE_RATE: 16_000,
  /** Llama: max prompts to generate per request */
  MAX_AI_PROMPTS: 5,
  /** Minimum total RAM (bytes) to enable Llama — ~6GB */
  LLAMA_MIN_RAM: 6 * 1024 * 1024 * 1024,
} as const;

// ── Image format helpers ─────────────────────────────────────────────────────

const MIME_FROM_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic", heif: "image/heif",
  gif: "image/gif", bmp: "image/bmp",
};

const UPLOADABLE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function extFromUri(uri: string): string {
  return (uri.split(".").pop() ?? "").split("?")[0].toLowerCase();
}

/**
 * Ensure the image at `uri` is in a backend-compatible format (JPEG/PNG/WebP).
 *
 * On iOS 11+, the default camera format is HEIC. expo-image-picker with
 * quality < 1 re-encodes to JPEG, but React Native's networking layer
 * auto-detects MIME from the file extension — so a `.HEIC` extension
 * causes `Content-Type: image/heic` in the multipart body regardless of
 * the `type` field we set in FormData.
 *
 * This helper detects non-uploadable formats and converts them to JPEG
 * using expo-image-manipulator, returning a URI with a `.jpg` extension
 * that RN will correctly identify as `image/jpeg`.
 */
async function ensureUploadableImage(
  uri: string,
  mimeType?: string | null,
): Promise<{ uri: string; mime: string; ext: string }> {
  const ext = extFromUri(uri);
  const detectedMime = mimeType ?? MIME_FROM_EXT[ext] ?? "application/octet-stream";

  if (UPLOADABLE_MIMES.has(detectedMime) && ["jpg", "jpeg", "png", "webp"].includes(ext)) {
    // Already uploadable and extension matches — pass through
    return {
      uri,
      mime: detectedMime,
      ext: detectedMime === "image/jpeg" ? "jpg" : detectedMime === "image/png" ? "png" : "webp",
    };
  }

  // Convert to JPEG — handles HEIC, HEIF, GIF, BMP, or mismatched extension
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [],
    { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { uri: result.uri, mime: "image/jpeg", ext: "jpg" };
}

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
   *
   * Handles HEIC/HEIF by converting to JPEG via expo-image-manipulator
   * before uploading, so the backend always receives a supported format.
   */
  async uploadSegment(
    uri: string,
    mimeType?: string | null,
  ): Promise<{ media_asset_id: string }> {
    const img = await ensureUploadableImage(uri, mimeType);
    const filename = `segment_${Date.now()}.${img.ext}`;
    console.log("[api.uploadSegment] Uploading to:", `${BASE}/upload/image`);
    console.log("[api.uploadSegment] File:", filename, "mime:", img.mime, "uri:", img.uri.substring(img.uri.length - 40));

    const formData = new FormData();
    formData.append("file", {
      uri: img.uri,
      name: filename,
      type: img.mime,
    } as unknown as Blob);

    // Do NOT set Content-Type manually — React Native must auto-generate the
    // multipart boundary. A manually set header without boundary breaks parsing.
    const t0 = Date.now();
    const r = await fetch(`${BASE}/upload/image`, {
      method: "POST",
      body: formData,
    });
    console.log("[api.uploadSegment] Response:", r.status, "in", Date.now() - t0, "ms");
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },

  /**
   * Upload a raw photo to the backend.
   * Returns media_asset_id (the signed WorldLabs asset UUID).
   *
   * Auto-converts HEIC/HEIF to JPEG before uploading.
   */
  async uploadPhoto(
    uri: string,
    filename: string,
    mimeType?: string | null,
  ): Promise<{ media_asset_id: string }> {
    const img = await ensureUploadableImage(uri, mimeType);
    const formData = new FormData();
    formData.append("file", {
      uri: img.uri,
      name: filename.replace(/\.heic$/i, ".jpg").replace(/\.heif$/i, ".jpg"),
      type: img.mime,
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

// ── ImageMasker native module ─────────────────────────────────────────────────
//
// Swift module that composites a binary mask PNG onto a source photo using
// Core Image (CIBlendWithMask), producing a transparent-background cutout PNG.
//
// Production: NativeModules.ImageMasker bridges to ImageMasker.swift.
// Stub: returns the source photo URI unchanged (no transparency compositing).
// To activate production mode: add ImageMasker.swift + ImageMasker.m to the
// Xcode project target (WorldGen target), then rebuild.

const ImageMaskerNative = NativeModules.ImageMasker as {
  /** Apply a grayscale mask PNG (base64, white=keep, black=discard) to a photo.
   *  invertMask=true inverts the mask before compositing (scene mode). */
  applyMask: (photoUri: string, maskBase64: string, invertMask: boolean) => Promise<string>;
} | undefined;

// ── PNG encoding helpers (pure JS, no external dependencies) ─────────────────
// Duplicated from execuTorchModels.tsx to avoid coupling between api.ts (data
// layer) and the React hooks file. These are zero-dependency pure functions.

function _encodeRawPNG(rgba: Uint8Array, w: number, h: number): string {
  const rowBytes = w * 4;
  const rawSize  = h * (rowBytes + 1);
  const raw      = new Uint8Array(rawSize);
  for (let y = 0; y < h; y++) {
    raw[y * (rowBytes + 1)] = 0;
    raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }
  const IHDR = _makeChunk("IHDR", (() => {
    const d = new DataView(new ArrayBuffer(13));
    d.setUint32(0, w); d.setUint32(4, h);
    d.setUint8(8, 8); d.setUint8(9, 6);
    return new Uint8Array(d.buffer);
  })());
  const IDAT = _makeChunk("IDAT", _deflateStored(raw));
  const IEND = _makeChunk("IEND", new Uint8Array(0));
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = _concat(sig, IHDR, IDAT, IEND);
  return _bufToBase64(png);
}

function _deflateStored(data: Uint8Array): Uint8Array {
  const BSIZE = 65535;
  const nBlocks = Math.ceil(data.length / BSIZE) || 1;
  const out = new Uint8Array(2 + nBlocks * 5 + data.length + 4);
  let o = 0;
  out[o++] = 0x78; out[o++] = 0x01;
  for (let i = 0; i < nBlocks; i++) {
    const chunk = data.subarray(i * BSIZE, Math.min((i + 1) * BSIZE, data.length));
    const last  = i === nBlocks - 1 ? 1 : 0;
    out[o++] = last;
    const len = chunk.length;
    out[o++] = len & 0xFF; out[o++] = (len >> 8) & 0xFF;
    out[o++] = ~len & 0xFF; out[o++] = (~len >> 8) & 0xFF;
    out.set(chunk, o); o += len;
  }
  let s1 = 1, s2 = 0;
  for (const b of data) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const dv = new DataView(out.buffer, o);
  dv.setUint32(0, (s2 << 16) | s1);
  return out.subarray(0, o + 4);
}

function _makeChunk(type: string, data: Uint8Array): Uint8Array {
  const buf = new Uint8Array(12 + data.length);
  const dv  = new DataView(buf.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
  buf.set(data, 8);
  let crc = 0xFFFFFFFF;
  for (let i = 4; i < 8 + data.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
  }
  dv.setUint32(8 + data.length, (crc ^ 0xFFFFFFFF) >>> 0);
  return buf;
}

function _concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) { out.set(a, offset); offset += a.length; }
  return out;
}

function _bufToBase64(buf: Uint8Array): string {
  let str = "";
  for (const b of buf) str += String.fromCharCode(b);
  return `data:image/png;base64,${btoa(str)}`;
}

// ── SAM2Module JS bridge ──────────────────────────────────────────────────────
//
// Wraps the SAM2Module native module (SAM2Module.swift + SAM2Module.m).
// Stubs return empty results so the pipeline degrades gracefully when the
// native module isn't linked (simulator builds without Xcode model setup).
//
// SAM2 flow:
//   1. sam2.loadModels()          — call once at app startup
//   2. sam2.encodeImage(uri)      — call once per photo (~180ms, cached)
//   3. sam2.decodeMask(points)    — call per tap point (~10ms, re-uses cache)

const SAM2Native = NativeModules.SAM2Module as {
  loadModels: () => Promise<void>;
  encodeImage: (imageUri: string) => Promise<void>;
  decodeMask: (pointsJson: string) => Promise<string>;
} | undefined;

export interface SAM2PointInput {
  x: number;      // normalised 0-1
  y: number;      // normalised 0-1
  label: 0 | 1;  // 1=include, 0=exclude
}

export const sam2 = {
  /** Load all 3 CoreML models. Call once at startup. No-op if not linked. */
  async loadModels(): Promise<void> {
    if (!SAM2Native) return;
    await SAM2Native.loadModels();
  },

  /** Encode image into SAM2 embedding. ~180ms on ANE. Cached for reuse. */
  async encodeImage(imageUri: string): Promise<void> {
    if (!SAM2Native) return;
    await SAM2Native.encodeImage(imageUri);
  },

  /**
   * Decode mask from cached embedding + tap points. ~10ms on ANE.
   * Returns base64 PNG mask (white=keep, black=discard).
   * Stub: returns empty string when native module is not linked.
   */
  async decodeMask(points: SAM2PointInput[]): Promise<string> {
    if (!SAM2Native || points.length === 0) return "";
    return SAM2Native.decodeMask(JSON.stringify(points));
  },

  /**
   * Apply a SAM2 mask onto a source photo to produce a transparent-background PNG.
   * Uses ImageMasker.swift (Core Image CIBlendWithMask) for compositing.
   * invertMask=true keeps background instead of subject (scene mode).
   */
  async applyMask(
    photoUri: string,
    maskBase64: string,
    invertMask = false,
  ): Promise<string> {
    if (!maskBase64) return photoUri;  // no mask — return source unchanged
    if (ImageMaskerNative) {
      return ImageMaskerNative.applyMask(photoUri, maskBase64, invertMask);
    }
    // Stub: no compositing without native module
    console.log("[ImageMasker] Stub — returning source photo");
    return photoUri;
  },
};

// ── Legacy confidence-map segmentation module ─────────────────────────────────
// Kept for reference. Use sam2 above instead.

export const segmentation = {
  /**
   * Given a PERSON confidence map, generate:
   *   maskBase64Uri — a blue-tinted RGBA PNG overlay for visual display
   *   cutoutUri     — a transparent-background PNG of the isolated subject
   *
   * threshold (0–1, default 0.5): pixels with confidence > threshold are kept.
   * invertMask (default false): if true, keep background instead of person.
   *
   * The cutout compositing uses the native ImageMasker module (Core Image).
   * When ImageMasker isn't linked, cutoutUri falls back to the source photo.
   */
  async applyPersonMask(
    photoUri: string,
    personMap: number[],
    width: number,
    height: number,
    threshold = 0.5,
    invertMask = false,
  ): Promise<{ maskBase64Uri: string; cutoutUri: string }> {
    const n = width * height;

    // Blue-tinted overlay: semi-transparent blue where person detected
    const overlayRgba = new Uint8Array(n * 4);
    // Grayscale binary mask: white=keep, black=discard (for ImageMasker)
    const maskRgba = new Uint8Array(n * 4);

    for (let i = 0; i < n; i++) {
      const conf = personMap[i] ?? 0;
      const keep = invertMask ? conf <= threshold : conf > threshold;

      if (keep) {
        overlayRgba[i * 4]     = 0;    // R
        overlayRgba[i * 4 + 1] = 130;  // G  (#0082FB tint)
        overlayRgba[i * 4 + 2] = 251;  // B
        overlayRgba[i * 4 + 3] = 110;  // A (semi-transparent)
        maskRgba[i * 4]     = 255;
        maskRgba[i * 4 + 1] = 255;
        maskRgba[i * 4 + 2] = 255;
        maskRgba[i * 4 + 3] = 255;
      }
      // else: overlayRgba stays transparent (alpha=0), maskRgba stays black (0)
    }

    const maskBase64Uri = _encodeRawPNG(overlayRgba, width, height);
    const binaryMaskUri = _encodeRawPNG(maskRgba, width, height);

    // Strip data URI prefix → raw base64 for the native module
    const maskB64 = binaryMaskUri.split(",")[1];

    let cutoutUri: string;
    if (ImageMaskerNative) {
      cutoutUri = await ImageMaskerNative.applyMask(photoUri, maskB64, invertMask);
    } else {
      // Stub: no per-pixel compositing without native module
      console.log("[ImageMasker] Stub — native module not linked, returning source photo");
      cutoutUri = photoUri;
    }

    return { maskBase64Uri, cutoutUri };
  },
};
