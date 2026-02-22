/**
 * ExecuTorchProvider — Central context that initialises all react-native-executorch
 * models once at app root and persists them across screen navigation.
 *
 * Models:
 *   1. SSD-MobileNet V3 — object detection (person auto-detect, ~50ms inference)
 *   2. Whisper tiny EN   — speech-to-text (voice world descriptions, ~2s)
 *   3. CLIP ViT-B/32     — scene understanding / anchor matching (~88MB)
 *   4. SmolLM2 135M      — text generation (creative world prompt gen, ~2s)
 *
 * All models download on first launch (~400MB total), then load from cache.
 * Each model exposes an `isReady` boolean. Screens degrade gracefully when
 * individual models aren't available yet.
 */

import React, { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useLLM,
  useObjectDetection,
  useSpeechToText,
  useImageEmbeddings,
  SMOLLM2_1_135M,
  WHISPER_TINY_EN,
  CLIP_VIT_BASE_PATCH32_IMAGE,
  SSDLITE_320_MOBILENET_V3_LARGE,
} from "react-native-executorch";
import { NativeModules } from "react-native";
import * as ImageManipulator from "expo-image-manipulator";
import { CLIP_ANCHORS } from "./clipAnchors";

// ── Image URI normalisation ───────────────────────────────────────────────────
//
// react-native-executorch models call C++ image loaders that require a
// real file:// path on disk. Photos library picks on iOS may return ph://
// or content:// URIs that the C++ layer cannot open.
//
// Fix: run every image through expo-image-manipulator which always writes
// a JPEG to the app's cache directory and returns a guaranteed file:// URI.
//
// ── Image size constants ────────────────────────────────────────────────────
// ExecuTorch models (SSD 320, CLIP 224) all do internal resizing,
// but the raw bitmap is still decoded into memory at full size first — causing
// OOM on 12MP iPhone photos (~48MB decoded).
// MODEL_MAX_PX: used for all ExecuTorch model inference.
// MASK_MAX_PX:  used for the segmentation compositing step — larger than model
//               size to keep cutout quality good enough for WorldLabs.
const MODEL_MAX_PX = 512;
const MASK_MAX_PX  = 2048;

/**
 * Resize + convert an image URI to a small JPEG safe for ExecuTorch inference.
 * Produces a file:// JPEG ≤ MODEL_MAX_PX (512px) on the long side.
 * Returns the URI and the actual output dimensions (needed to normalise SSD coords).
 *
 * Do NOT use for final uploads to WorldLabs — pass the original photoUri there.
 * For the mask-compositing step, use prepareMaskSource() instead.
 */
export async function normalizeImageUri(uri: string): Promise<{ uri: string; width: number; height: number }> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: MODEL_MAX_PX } }],
      { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG },
    );
    console.log("[normalizeImageUri] output:", result.width, "x", result.height);
    return { uri: result.uri, width: result.width, height: result.height };
  } catch (e) {
    console.warn("[normalizeImageUri] failed:", e);
    return { uri, width: MODEL_MAX_PX, height: MODEL_MAX_PX };
  }
}

/**
 * Convert an image to a capped-resolution JPEG for mask compositing.
 * 1024px gives enough quality for the WorldLabs cutout upload while
 * keeping the compositing memory budget under ~12MB.
 */
export async function prepareMaskSource(uri: string): Promise<string> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: MASK_MAX_PX } }],
      { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
    );
    return result.uri;
  } catch (e) {
    console.warn("[prepareMaskSource] failed:", e);
    return uri;
  }
}

// ── Depth preview ────────────────────────────────────────────────────────────

export type DepthQuality = "good" | "low" | "unknown";

export interface DepthPreviewResult {
  /** Base64-encoded PNG of the depth heatmap (near=blue, far=red) */
  heatmapBase64: string | null;
  /** Subjective quality score based on depth variance */
  quality: DepthQuality;
  /** Human-readable label */
  label: string;
}

/**
 * Native bridge for Depth Anything V2 Small (CoreML .mlpackage).
 * Returns a flat Float32Array of normalised depth values (0=near, 1=far).
 * Falls back gracefully if the native module is not bundled.
 */
const DepthAnythingV2 = NativeModules.DepthAnythingV2 as {
  estimateDepth: (imageUri: string) => Promise<{
    values: number[];   // flat row-major depth values, 0-1
    width: number;
    height: number;
  }>;
} | undefined;

/**
 * useDepthPreview — run Depth Anything V2 on a captured photo URI.
 * Returns a heatmap PNG (base64) and a quality score.
 * Non-blocking: if the model isn't loaded, returns { quality: "unknown" }.
 *
 * Integration note: Depth Anything V2 Small CoreML model must be bundled in
 * the Xcode target. Convert with: github.com/snowzurfer/depthanythingv2-coreml-conversion
 * Then add ExecuTorchDepthModule.swift bridging DepthAnythingV2 NativeModule.
 */
export function useDepthPreview() {
  const [result, setResult] = useState<DepthPreviewResult>({
    heatmapBase64: null,
    quality: "unknown",
    label: "",
  });
  const [running, setRunning] = useState(false);

  const analyzeDepth = useCallback(async (imageUri: string): Promise<DepthPreviewResult> => {
    if (!DepthAnythingV2) {
      // Stub: return a friendly fallback without blocking
      return { heatmapBase64: null, quality: "unknown", label: "Depth preview unavailable" };
    }

    setRunning(true);
    try {
      const { values, width, height } = await DepthAnythingV2.estimateDepth(imageUri);

      // Compute variance as quality indicator
      const n = values.length;
      const mean = values.reduce((a, v) => a + v, 0) / n;
      const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / n;

      // Heuristic: variance > 0.05 = good scene depth, else flat
      const quality: DepthQuality = variance > 0.05 ? "good" : "low";
      const label =
        quality === "good"
          ? `Good scene depth (${(variance * 100).toFixed(0)}%)`
          : "Low depth — try moving further back";

      // Build a colour heatmap PNG: near=blue (#0082FB), far=red (#FF4444)
      const rgba = new Uint8Array(width * height * 4);
      for (let i = 0; i < n; i++) {
        const d = values[i]; // 0 = near, 1 = far
        // Lerp blue→red
        rgba[i * 4]     = Math.round(d * 255);           // R
        rgba[i * 4 + 1] = 0;                              // G
        rgba[i * 4 + 2] = Math.round((1 - d) * 251);     // B
        rgba[i * 4 + 3] = 200;                            // A (semi-transparent)
      }

      // Encode as base64 data URI using a minimal raw PNG encoder
      const heatmapBase64 = encodeRawPNG(rgba, width, height);

      const res: DepthPreviewResult = { heatmapBase64, quality, label };
      setResult(res);
      return res;
    } catch (e) {
      console.warn("[DepthAnythingV2]", e);
      return { heatmapBase64: null, quality: "unknown", label: "" };
    } finally {
      setRunning(false);
    }
  }, []);

  return { analyzeDepth, depthResult: result, depthRunning: running };
}

/**
 * Minimal RGBA→PNG encoder (no zlib compression, only stores).
 * Sufficient for small heatmap images (<256×256).
 * Exported so api.ts can reuse for mask PNGs without circular import.
 */
export function encodeRawPNG(rgba: Uint8Array, w: number, h: number): string {
  const rowBytes = w * 4;
  const rawSize  = h * (rowBytes + 1); // +1 for filter byte per row
  const raw      = new Uint8Array(rawSize);
  for (let y = 0; y < h; y++) {
    raw[y * (rowBytes + 1)] = 0; // None filter
    raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }

  // Build minimal PNG (no compression — uses BTYPE=00 stored blocks)
  const IHDR = makeChunk("IHDR", (() => {
    const d = new DataView(new ArrayBuffer(13));
    d.setUint32(0, w); d.setUint32(4, h);
    d.setUint8(8, 8); d.setUint8(9, 6); // bit depth 8, RGBA
    return new Uint8Array(d.buffer);
  })());

  const IDAT = makeChunk("IDAT", deflateStored(raw));
  const IEND = makeChunk("IEND", new Uint8Array(0));

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = concat(sig, IHDR, IDAT, IEND);
  return bufToBase64(png);
}

function deflateStored(data: Uint8Array): Uint8Array {
  const BSIZE = 65535;
  const nBlocks = Math.ceil(data.length / BSIZE);
  const out = new Uint8Array(2 + nBlocks * 5 + data.length + 4);
  let o = 0;
  out[o++] = 0x78; out[o++] = 0x01; // zlib header
  for (let i = 0; i < nBlocks; i++) {
    const chunk = data.subarray(i * BSIZE, Math.min((i + 1) * BSIZE, data.length));
    const last  = i === nBlocks - 1 ? 1 : 0;
    out[o++] = last;
    const len = chunk.length;
    out[o++] = len & 0xFF; out[o++] = (len >> 8) & 0xFF;
    out[o++] = ~len & 0xFF; out[o++] = (~len >> 8) & 0xFF;
    out.set(chunk, o); o += len;
  }
  // Adler-32
  let s1 = 1, s2 = 0;
  for (const b of data) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const dv = new DataView(out.buffer, o);
  dv.setUint32(0, (s2 << 16) | s1);
  return out.subarray(0, o + 4);
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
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

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) { out.set(a, offset); offset += a.length; }
  return out;
}

function bufToBase64(buf: Uint8Array): string {
  let str = "";
  for (const b of buf) str += String.fromCharCode(b);
  return `data:image/png;base64,${btoa(str)}`;
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface Detection {
  bbox: { x1: number; y1: number; x2: number; y2: number };
  label: string;
  score: number;
}

export interface SceneDescription {
  sceneType: string;
  confidence: number;
  visualContext: string;
}

export interface SAM2Point {
  x: number;  // normalised 0-1
  y: number;  // normalised 0-1
  label: 0 | 1;  // 1 = positive (include), 0 = negative (exclude)
}

// ── SAM2 native module bridge ─────────────────────────────────────────────────
// Bridged from SAM2Module.swift via RCT_EXTERN_MODULE.
// Models: SAM2_1TinyImageEncoderFLOAT16.mlpackage (ANE)
//         SAM2_1TinyPromptEncoderFLOAT16.mlpackage (ANE)
//         SAM2_1TinyMaskDecoderFLOAT16.mlpackage   (ANE)
const SAM2Native = NativeModules.SAM2Module as {
  /** Load all 3 CoreML models from app bundle. Call once at startup. */
  loadModels: () => Promise<void>;
  /** Run image encoder. ~180ms. Caches embedding inside the native module. */
  encodeImage: (imageUri: string) => Promise<void>;
  /** Run prompt+mask decoder using cached embedding. ~10ms per call.
   *  pointsJson: JSON array of {x, y, label} objects (0-1 normalised). */
  decodeMask: (pointsJson: string) => Promise<string>;  // returns base64 PNG
} | undefined;

interface ExecuTorchContextValue {
  // Per-model readiness
  llmReady: boolean;
  detectorReady: boolean;
  sttReady: boolean;
  clipReady: boolean;
  sam2Ready: boolean;
  allReady: boolean;

  // Per-model download/load progress (0-1, or null if not applicable)
  llmProgress: number | null;
  detectorProgress: number | null;
  sttProgress: number | null;
  clipProgress: number | null;

  // High-level helpers
  detectAndLocate: (imageUri: string) => Promise<{
    center: { cx: number; cy: number } | null;
    detections: Detection[];
  }>;
  generateWorldPrompts: (labels: string[], voiceHint?: string, visualContext?: string) => Promise<string[]>;
  transcribeVoice: (audioBuffer: Float32Array) => Promise<string>;
  describeSceneFromImage: (imageUri: string) => Promise<SceneDescription>;
  /** Encode photo with SAM2.1 Tiny encoder. ~180ms, result cached in native module. */
  sam2Encode: (imageUri: string) => Promise<void>;
  /** Decode mask from cached encoding + point prompts. ~10ms per call. */
  sam2Decode: (points: SAM2Point[]) => Promise<string>;  // base64 PNG mask
}

const ExecuTorchContext = createContext<ExecuTorchContextValue | null>(null);

// ── Constants ────────────────────────────────────────────────────────────────

const PERSON_SCORE_THRESHOLD = 0.4;

const PROMPT_SYSTEM = `You place a person into creative 3D environments. For each number, write one specific place with lighting and mood. Only describe the environment, not the person. Keep each under 15 words.

1. Misty bamboo forest at sunrise, golden light through dense stalks
2. Neon Tokyo alley at midnight, rain-slicked pavement reflecting signs
3. Ancient stone temple overgrown with vines, warm afternoon light
4. Frozen alpine lake under aurora borealis, snow-capped peaks
5. Candlelit library with towering bookshelves, dust motes in warm light`;

// Curated fallback prompts — used when SmolLM2 can't generate good output.
// Grouped into themed sets so the user always gets diverse, high-quality options.
const FALLBACK_PROMPTS = [
  "Misty bamboo forest at sunrise with golden light filtering through dense stalks",
  "Neon-lit Tokyo alley at midnight, rain-slicked pavement reflecting glowing signs",
  "Ancient stone temple courtyard overgrown with vines in warm afternoon light",
  "Frozen alpine lake surrounded by snow-capped peaks under shimmering aurora borealis",
  "Cozy candlelit library with towering bookshelves and dust motes in the air",
  "Sunlit Mediterranean cliffside overlooking turquoise water, white stone archways",
  "Cyberpunk rooftop at dusk with holographic billboards and distant city skyline",
  "Enchanted mushroom grove at twilight, bioluminescent fungi casting soft blue glow",
  "Grand marble cathedral with light streaming through stained glass windows",
  "Desert oasis under a canopy of date palms, warm golden hour light on sand dunes",
  "Rainy London street at night, cobblestones reflecting warm lamplight and red phone box",
  "Volcanic landscape with lava rivers, dramatic red sky and obsidian rock formations",
];

/** Pick 5 random prompts from the fallback set, shuffled. */
function pickFallbackPrompts(): string[] {
  const shuffled = [...FALLBACK_PROMPTS].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 5);
}

// ── SmolLM2 response parser ────────────────────────────────────────────────
// Handles JSON arrays, numbered lists, and structured "Describe the scene"
// formats that the 135M model sometimes produces.
function parsePromptResponse(text: string): string[] {
  const clean = (s: string) =>
    s.replace(/^["'"\u201C\u201D]+|["'"\u201C\u201D]+$/g, "")  // strip quotes
     .replace(/:$/, "")                                          // strip trailing colon
     .trim();

  const isGoodPrompt = (s: string) =>
    s.length > 10 &&
    s.length < 200 &&
    !/^(these|rules|describe|suggested|example|note)/i.test(s) &&
    !/^\*/m.test(s);

  // 1. Try JSON array
  try {
    const match = text.match(/\[[\s\S]*?\]/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const results = parsed.slice(0, 5).map(String).map(clean).filter(isGoodPrompt);
        if (results.length >= 2) return results;
      }
    }
  } catch { /* fall through */ }

  // 2. Extract "Describe the scene:" quoted text (structured format)
  const sceneQuotes = [...text.matchAll(/Describe the scene:\s*[""\u201C]([^""\u201D]+)[""\u201D]/gi)]
    .map(m => clean(m[1]))
    .filter(isGoodPrompt);
  if (sceneQuotes.length >= 2) return sceneQuotes.slice(0, 5);

  // 3. Numbered list: "1. ..." or "1) ..." — take only lines starting with a number
  const numbered = text.split("\n")
    .map(l => l.trim())
    .filter(l => /^\d+[\.\)]\s/.test(l))
    .map(l => clean(l.replace(/^\d+[\.\)]\s*/, "")))
    .filter(isGoodPrompt);
  if (numbered.length >= 2) return numbered.slice(0, 5);

  // 4. Last resort: any quoted strings in the text
  const allQuoted = [...text.matchAll(/[""\u201C]([^""\u201D]{15,150})[""\u201D]/g)]
    .map(m => clean(m[1]))
    .filter(isGoodPrompt);
  if (allQuoted.length >= 2) {
    // Deduplicate similar prompts
    const unique = allQuoted.filter((s, i) =>
      allQuoted.findIndex(o => o.substring(0, 30) === s.substring(0, 30)) === i,
    );
    return unique.slice(0, 5);
  }

  return [];
}

// ── CLIP cosine similarity ─────────────────────────────────────────────────
function cosineSimilarity(a: Float32Array | number[], b: Float32Array | number[]): number {
  let dot = 0, normA = 0, normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot   += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

// ── Scene type inference from SSD detections (for live camera feed) ────────
const SCENE_HINT_MAP: Record<string, string[]> = {
  forest:     ["potted plant", "bird", "dog", "cat", "bicycle", "backpack", "bench"],
  mountains:  ["snowboard", "skis", "person", "backpack", "sports ball"],
  ruins:      ["building", "clock", "chair", "book", "laptop", "bottle"],
  beach:      ["surfboard", "boat", "umbrella", "frisbee", "kite", "sports ball"],
  cyberpunk:  ["car", "motorcycle", "traffic light", "stop sign", "truck", "bus"],
  space:      ["tv", "laptop", "remote", "cell phone", "keyboard", "mouse"],
  underwater: ["fish", "boat", "umbrella", "surfboard"],
  desert:     ["horse", "cow", "sheep", "camel", "elephant", "giraffe"],
};

export function inferSceneType(detections: Detection[]): string | null {
  const labels = detections.map(d => d.label.toLowerCase());
  const scores: Record<string, number> = {};
  for (const [scene, keywords] of Object.entries(SCENE_HINT_MAP)) {
    scores[scene] = keywords.filter(k => labels.includes(k)).length;
  }
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : null;
}

// ── Provider ─────────────────────────────────────────────────────────────────

export function ExecuTorchProvider({ children }: { children: React.ReactNode }) {
  // ── react-native-executorch hooks ────────────────────────────────────────
  // Load lighter models first (SSD ~10MB, Whisper ~40MB, CLIP ~88MB).
  // SmolLM2 (~180MB + tokenizer) loads only after they finish to avoid OOM.
  const [llmEnabled, setLlmEnabled] = useState(false);

  // SSD-MobileNet V3 Large: pre-built for RNE 0.5.x runtime (~10MB, 91 COCO classes).
  // Do NOT replace with YOLO11n — causes OperatorMissing (error 20).
  const detector = useObjectDetection({ model: SSDLITE_320_MOBILENET_V3_LARGE });
  const stt      = useSpeechToText({ model: WHISPER_TINY_EN });
  const clip     = useImageEmbeddings({ model: CLIP_VIT_BASE_PATCH32_IMAGE });

  // SmolLM2 135M bf16: ~258MB on disk, ~100-200MB RAM. Much lighter than 360M
  // quantized (1.3GB!) which caused OOM crashes. bf16 originals are actually smaller
  // than 8da4w quantized for SmolLM2 due to per-group metadata overhead.
  // preventLoad keeps it idle until lighter models have finished downloading.
  const llm = useLLM({ model: SMOLLM2_1_135M, preventLoad: !llmEnabled });

  // Unlock SmolLM2 once the three lighter models have all downloaded.
  const detectorDone = detector.isReady ?? false;
  const sttDone      = stt.isReady      ?? false;
  const clipDone     = clip.isReady     ?? false;
  useEffect(() => {
    if (detectorDone && sttDone && clipDone && !llmEnabled) {
      setLlmEnabled(true);
    }
  }, [detectorDone, sttDone, clipDone, llmEnabled]);

  // SAM2 segmentation handled by native CoreML module (SAM2Module.swift, ~10ms decode).

  // Load SAM2 CoreML models from app bundle on first mount.
  // Must complete before encodeImage() or decodeMask() are called.
  useEffect(() => {
    if (SAM2Native) {
      SAM2Native.loadModels()
        .then(() => console.log("[SAM2] Models loaded"))
        .catch((e: unknown) => console.warn("[SAM2] loadModels failed:", e));
    }
  }, []);

  // Ref to always access the latest llm object from inside async callbacks,
  // avoiding stale closures where llm.response would read the render-time snapshot.
  const llmRef = useRef(llm);
  llmRef.current = llm;

  const llmReady      = llm.isReady ?? false;
  const detectorReady = detectorDone;
  const sttReady      = sttDone;
  const clipReady     = clipDone;
  // SAM2 is ready when the native module is linked (models loaded from bundle).
  const sam2Ready     = !!SAM2Native;
  // allReady: all 4 RNE models must be loaded before camera screen opens.
  // SAM2 is optional — degrade gracefully if not bundled (simulator builds).
  const allReady      = llmReady && detectorReady && sttReady && clipReady;

  // Progress values — react-native-executorch exposes downloadProgress on hooks
  const llmProgress      = llm.downloadProgress      ?? null;
  const detectorProgress = detector.downloadProgress ?? null;
  const sttProgress      = stt.downloadProgress      ?? null;
  const clipProgress     = clip.downloadProgress     ?? null;

  /**
   * Run SSD-MobileNet ONCE on an image, returning both the full detection list
   * and the centre of the highest-confidence "person" bbox.
   *
   * IMPORTANT: ExecuTorch Method::execute() is NOT thread-safe for the same
   * instance. Calling detector.forward() concurrently (e.g. via Promise.all)
   * causes InvalidState (error 2). Always use this single function instead of
   * separate detectPersonCenter + detectObjects calls.
   */
  const detectAndLocate = useCallback(
    async (imageUri: string): Promise<{
      center: { cx: number; cy: number } | null;
      detections: Detection[];
    }> => {
      if (!detectorReady) {
        console.log("[detectAndLocate] Detector NOT ready, returning empty");
        return { center: null, detections: [] };
      }

      console.log("[detectAndLocate] Running SSD on:", imageUri.substring(imageUri.length - 30));
      const { uri: normalizedUri, width: imgW, height: imgH } = await normalizeImageUri(imageUri);
      console.log("[detectAndLocate] Normalized:", normalizedUri.substring(normalizedUri.length - 30), `${imgW}x${imgH}`);
      const rawDetections: Detection[] = await detector.forward(normalizedUri);
      console.log("[detectAndLocate] Raw SSD returned", rawDetections.length, "detections");

      // Filter to PERSON detections only — the pipeline segments a person cutout
      // for WorldLabs world generation. Non-person detections (dog, TV, etc.)
      // confuse the SAM2 point prompt and produce incorrect masks.
      const personOnly = rawDetections.filter(
        d => d.label.toUpperCase() === "PERSON",
      );
      console.log("[detectAndLocate] Filtered to person-only:", personOnly.length, "of", rawDetections.length);

      // RNE returns bbox coords in the input image's pixel space (not 0-1).
      // Normalise all detections to 0-1 range using the actual image dimensions.
      const detections: Detection[] = personOnly.map(d => {
        const maxCoord = Math.max(d.bbox.x2, d.bbox.y2);
        const isPixel = maxCoord > 1.5;
        const nw = isPixel ? imgW : 1;
        const nh = isPixel ? imgH : 1;
        return {
          ...d,
          bbox: {
            x1: d.bbox.x1 / nw,
            y1: d.bbox.y1 / nh,
            x2: d.bbox.x2 / nw,
            y2: d.bbox.y2 / nh,
          },
        };
      });

      if (detections.length > 0) {
        console.log("[detectAndLocate] Normalised bbox[0]:", detections[0].bbox, `(from ${imgW}x${imgH})`);
      }

      // Find highest-confidence person for SAM2 point prompt
      const people = detections
        .filter((d) => d.label.toUpperCase() === "PERSON" && d.score >= PERSON_SCORE_THRESHOLD)
        .sort((a, b) => b.score - a.score);

      let center: { cx: number; cy: number } | null = null;
      if (people.length > 0) {
        const { x1, y1, x2, y2 } = people[0].bbox;
        console.log("[detectAndLocate] Best person bbox (normalised):", { x1, y1, x2, y2 }, "score:", people[0].score);
        center = {
          cx: Math.min(1, Math.max(0, (x1 + x2) / 2)),
          cy: Math.min(1, Math.max(0, (y1 + y2) / 2)),
        };
        console.log("[detectAndLocate] Person center:", center);
      } else {
        console.log("[detectAndLocate] No person detected above threshold", PERSON_SCORE_THRESHOLD);
      }

      return { center, detections };
    },
    [detectorReady, detector],
  );

  /**
   * Feed CLIP visual context + SSD labels (+ optional voice hint) to SmolLM2
   * to generate 5 creative world scene prompts.
   *
   * visualContext: optional string from describeSceneFromImage() — the CLIP
   *   scene match result that tells the LLM what the photo visually looks like.
   */
  const generateWorldPrompts = useCallback(
    async (labels: string[], voiceHint?: string, visualContext?: string): Promise<string[]> => {
      // If no strong context signals, skip LLM entirely and use curated prompts
      const hasContext = !!visualContext || !!voiceHint;
      if (!llmReady || !hasContext) {
        console.log("[SmolLM2] Skipping LLM — using fallback prompts. llmReady:", llmReady, "hasContext:", hasContext);
        return pickFallbackPrompts();
      }

      const context: string[] = [];
      if (visualContext) context.push(visualContext);
      if (labels.length > 0) context.push(`Photo contains: ${labels.join(", ")}`);
      if (voiceHint) context.push(`User wants: "${voiceHint}"`);

      const userMsg = context.join(". ") + ".\n\nPlace this subject in 5 different environments:\n1.";

      // generate() accumulates text in llm.response. We interrupt after we
      // see 5 numbered lines or hit the token limit. Check every 30ms.
      const MAX_TOKENS = 200;
      const tokenCheckInterval = setInterval(() => {
        const cur = llmRef.current;
        const generated = cur.getGeneratedTokenCount?.() ?? 0;
        const resp = cur.response ?? "";
        // Stop early: found 5th numbered line, closing bracket, or hit token limit
        const has5 = /\n\s*5[\.\)]\s/.test(resp) && resp.length > resp.lastIndexOf("\n5") + 20;
        if (resp.includes("]") || has5 || generated >= MAX_TOKENS) {
          cur.interrupt?.();
          clearInterval(tokenCheckInterval);
        }
      }, 30);

      try {
        await llm.generate([
          { role: "system", content: PROMPT_SYSTEM },
          { role: "user", content: userMsg },
        ]);
      } finally {
        clearInterval(tokenCheckInterval);
      }

      const responseText = llmRef.current.response;
      console.log("[SmolLM2] Raw response:", responseText.slice(0, 500));

      // Parse: try JSON array first, then numbered list fallback
      const prompts = parsePromptResponse(responseText);
      if (prompts.length >= 2) return prompts;

      // LLM output was unusable — fall back to curated prompts
      console.log("[SmolLM2] Parse failed, using fallback prompts");
      return pickFallbackPrompts();
    },
    [llmReady, llm],
  );

  /**
   * Run CLIP on an image and compare it against pre-computed anchor embeddings
   * for each world preset. Returns the best matching scene type + a natural
   * language description string to enrich the LLM prompt.
   *
   * Falls back gracefully if CLIP isn't loaded yet.
   */
  const describeSceneFromImage = useCallback(
    async (imageUri: string): Promise<SceneDescription> => {
      if (!clipReady) {
        return { sceneType: "unknown", confidence: 0, visualContext: "" };
      }
      try {
        const { uri: normalizedUri } = await normalizeImageUri(imageUri);
        // forward() returns the image embedding as a number[] or Float32Array
        const emb: Float32Array | number[] = await clip.forward(normalizedUri);
        const scores = CLIP_ANCHORS.map(anchor => ({
          preset:  anchor.preset,
          label:   anchor.label,
          score:   cosineSimilarity(emb, anchor.embedding),
        })).sort((a, b) => b.score - a.score);

        const best = scores[0];
        const confidence = Math.max(0, Math.min(1, best.score));
        console.log(`[CLIP] Top matches: ${scores.slice(0, 4).map(s => `${s.label} ${(s.score * 100).toFixed(0)}%`).join(", ")}`);
        // Only pass scene context when CLIP is reasonably confident.
        // Below 0.15, the match is essentially random — don't mislead the LLM
        // or show nonsense labels like "underwater 6%" in the UI.
        if (confidence < 0.15) {
          return { sceneType: "unknown", confidence, visualContext: "" };
        }
        const visualContext =
          confidence > 0.3
            ? `${best.label} environment. Also resembles: ${scores.slice(1, 3).map(s => s.label.toLowerCase()).join(", ")}.`
            : `Possibly ${best.label.toLowerCase()} environment.`;

        return { sceneType: best.label, confidence, visualContext };
      } catch (e) {
        console.warn("[CLIP] describeSceneFromImage failed:", e);
        return { sceneType: "unknown", confidence: 0, visualContext: "" };
      }
    },
    [clipReady, clip],
  );

  /**
   * Run SAM2.1 Tiny image encoder (CoreML ANE) on a photo.
   * ~180ms. Caches the image embedding inside SAM2Module.swift.
   * Must be called once per photo, before any sam2Decode calls.
   */
  const sam2Encode = useCallback(
    async (imageUri: string): Promise<void> => {
      if (!SAM2Native) {
        console.warn("[SAM2] Native module not linked — encoder skipped");
        return;
      }
      const normalized = await prepareMaskSource(imageUri);  // 1024px JPEG
      console.log("[SAM2/encode] Input URI:", normalized.substring(normalized.length - 40));
      await SAM2Native.encodeImage(normalized);
      console.log("[SAM2/encode] Complete");
    },
    [],
  );

  /**
   * Run SAM2.1 Tiny prompt+mask decoder (CoreML ANE) using the cached embedding.
   * ~10ms per call. Supports multi-point refinement: pass positive (label=1)
   * and negative (label=0) points accumulated across taps.
   * Returns a base64 PNG mask (white=keep, black=discard).
   */
  const sam2Decode = useCallback(
    async (points: SAM2Point[]): Promise<string> => {
      if (!SAM2Native) {
        console.warn("[SAM2] Native module not linked — returning empty mask");
        return "";
      }
      if (points.length === 0) {
        console.warn("[SAM2] No points provided to decoder");
        return "";
      }
      console.log("[SAM2/decode] Points:", JSON.stringify(points));
      // Timeout guard: mask decoder can hang when ANE compilation fails and CPU
      // fallback stalls. Cap at 15 seconds.
      const result = await Promise.race([
        SAM2Native.decodeMask(JSON.stringify(points)),
        new Promise<string>((_, rej) =>
          setTimeout(() => rej(new Error("SAM2 decode timed out after 15s")), 15000)
        ),
      ]);
      console.log("[SAM2/decode] Mask base64 length:", result?.length ?? 0);
      return result;
    },
    [],
  );

  /**
   * Transcribe a voice recording using Whisper tiny EN.
   * Expects a Float32Array of 16kHz mono audio samples
   * (matching Web Audio API's getChannelData(0) output).
   */
  const transcribeVoice = useCallback(
    async (audioBuffer: Float32Array): Promise<string> => {
      if (!sttReady) return "";
      return stt.transcribe(audioBuffer);
    },
    [sttReady, stt],
  );

  const value = useMemo<ExecuTorchContextValue>(
    () => ({
      llmReady,
      detectorReady,
      sttReady,
      clipReady,
      sam2Ready,
      allReady,
      llmProgress,
      detectorProgress,
      sttProgress,
      clipProgress,
      detectAndLocate,
      generateWorldPrompts,
      transcribeVoice,
      describeSceneFromImage,
      sam2Encode,
      sam2Decode,
    }),
    [
      llmReady, detectorReady, sttReady, clipReady, sam2Ready, allReady,
      llmProgress, detectorProgress, sttProgress, clipProgress,
      detectAndLocate, generateWorldPrompts, transcribeVoice,
      describeSceneFromImage, sam2Encode, sam2Decode,
    ],
  );

  return (
    <ExecuTorchContext.Provider value={value}>
      {children}
    </ExecuTorchContext.Provider>
  );
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useExecuTorch(): ExecuTorchContextValue {
  const ctx = useContext(ExecuTorchContext);
  if (!ctx) {
    throw new Error("useExecuTorch must be used within <ExecuTorchProvider>");
  }
  return ctx;
}
