/**
 * Supabase client — mobile (Expo React Native)
 *
 * Used for:
 *   1. Pipeline transparency: INSERT a `generation_jobs` row at pipeline START,
 *      then UPDATE its `pipeline` JSONB column after each step. The web dashboard
 *      subscribes to these Realtime events and shows live progress.
 *   2. Image uploads: source photo + cutout PNG → Supabase Storage
 *      (`pipeline-images` bucket), with public URLs written back to the row.
 *
 * Setup:
 *   npm install @supabase/supabase-js
 *
 * Add to .env (Expo):
 *   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { File as ExpoFile } from "expo-file-system";

const SUPABASE_URL      = process.env.EXPO_PUBLIC_SUPABASE_URL      ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

function makeClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    if (__DEV__) {
      console.log(
        "[Supabase] EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY not set — " +
        "Realtime sync disabled. Set them in .env for cross-device dashboard updates."
      );
    }
    return null;
  }
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

export const supabase: SupabaseClient | null = makeClient();

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PipelineStep {
  id: string;
  label: string;
  model: string;
  status: "pending" | "active" | "done" | "skipped" | "error";
  elapsed: number | null;
}

export interface PipelineData {
  steps: PipelineStep[];
  detections?: Array<{
    bbox: { x1: number; y1: number; x2: number; y2: number };
    label: string;
    score: number;
  }>;
  clip?: {
    sceneType: string;
    confidence: number;
    visualContext: string;
  };
  prompt?: string;
  alternativePrompts?: string[];
  totalElapsed?: number;
  sceneMode?: boolean;
}

/** @deprecated Use createPipelineJob + finalizePipelineJob instead */
export interface GenerationJob {
  world_id:   number;
  preset_id?: string;
  status?:    string;
}

// ── Pipeline job lifecycle ────────────────────────────────────────────────────

/**
 * INSERT a generation_jobs row at pipeline START.
 * Returns the job UUID for subsequent step updates.
 */
export async function createPipelineJob(
  initialSteps: PipelineStep[],
  sceneMode: boolean,
): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("generation_jobs")
      .insert({
        status: "processing",
        pipeline: { steps: initialSteps, sceneMode } as PipelineData,
        pipeline_started_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error) {
      console.warn("[Supabase] createPipelineJob:", error.message);
      return null;
    }
    return data.id;
  } catch (e) {
    console.warn("[Supabase] createPipelineJob exception:", e);
    return null;
  }
}

/**
 * Fire-and-forget UPDATE — patches a single step in the pipeline JSONB
 * and optionally merges extra data (detections, clip, prompt).
 */
export function updatePipelineStep(
  jobId: string | null,
  stepId: string,
  update: Partial<PipelineStep>,
  extras?: Partial<PipelineData>,
): void {
  if (!supabase || !jobId) return;
  (async () => {
    try {
      const { data: current } = await supabase
        .from("generation_jobs")
        .select("pipeline")
        .eq("id", jobId)
        .single();
      if (!current) return;

      const pipeline: PipelineData = current.pipeline ?? { steps: [] };
      pipeline.steps = pipeline.steps.map(s =>
        s.id === stepId ? { ...s, ...update } : s,
      );
      if (extras) Object.assign(pipeline, extras);

      await supabase
        .from("generation_jobs")
        .update({ pipeline })
        .eq("id", jobId);
    } catch (e) {
      console.warn("[Supabase] updatePipelineStep:", e);
    }
  })();
}

/**
 * Final UPDATE — sets world_id, terminal status, and total elapsed time.
 */
export function finalizePipelineJob(
  jobId: string | null,
  worldId: number | null,
  status: "complete" | "failed",
  totalElapsed: number,
): void {
  if (!supabase || !jobId) return;
  (async () => {
    try {
      const { data: current } = await supabase
        .from("generation_jobs")
        .select("pipeline")
        .eq("id", jobId)
        .single();

      const pipeline: PipelineData = current?.pipeline ?? { steps: [] };
      pipeline.totalElapsed = totalElapsed;

      await supabase
        .from("generation_jobs")
        .update({ world_id: worldId, status, pipeline })
        .eq("id", jobId);
    } catch (e) {
      console.warn("[Supabase] finalizePipelineJob:", e);
    }
  })();
}

/**
 * Upload an image to Supabase Storage (pipeline-images bucket).
 * Fire-and-forget — runs in background, writes the path back to the job row.
 */
export function uploadPipelineImage(
  jobId: string | null,
  imageUri: string,
  type: "source" | "cutout",
): void {
  if (!supabase || !jobId) return;
  (async () => {
    try {
      // Use expo-file-system v19 File class — fetch(file://...).blob() returns
      // 0-byte blobs on iOS (known React Native limitation). The new File class
      // extends Blob and provides proper arrayBuffer() reading.
      const file = new ExpoFile(imageUri);
      const buffer = await file.arrayBuffer();

      const ext = imageUri.split(".").pop()?.split("?")[0]?.toLowerCase() ?? "jpg";
      const path = `${jobId}/${type}.${ext}`;
      const contentType = `image/${ext === "jpg" ? "jpeg" : ext}`;

      console.log(`[Supabase] uploadPipelineImage ${type}: ${(buffer.byteLength / 1024).toFixed(0)} KB → ${path}`);

      const { error: uploadErr } = await supabase.storage
        .from("pipeline-images")
        .upload(path, buffer, {
          contentType,
          upsert: true,
        });
      if (uploadErr) {
        console.warn(`[Supabase] uploadPipelineImage ${type}:`, uploadErr.message);
        return;
      }

      const col = type === "source" ? "source_image_path" : "cutout_image_path";
      await supabase
        .from("generation_jobs")
        .update({ [col]: path })
        .eq("id", jobId);

      console.log(`[Supabase] uploadPipelineImage ${type}: success → ${path}`);
    } catch (e) {
      console.warn(`[Supabase] uploadPipelineImage ${type}:`, e);
    }
  })();
}

// ── Legacy ────────────────────────────────────────────────────────────────────

/** @deprecated Use createPipelineJob + finalizePipelineJob instead */
export async function notifyWorldCreated(job: GenerationJob): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("generation_jobs").insert(job);
  if (error) console.warn("[Supabase] notifyWorldCreated error:", error.message);
}
