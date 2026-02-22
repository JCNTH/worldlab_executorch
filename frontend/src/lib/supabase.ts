/**
 * Supabase client — web (Next.js)
 *
 * Used for:
 *   1. Supabase Realtime subscription — listens for INSERT (pipeline started)
 *      and UPDATE (step-by-step progress) on `generation_jobs`.
 *   2. Pipeline image URLs — resolves Storage paths to public URLs for
 *      source photo and cutout thumbnails shown in the PipelineCard.
 *
 * Setup:
 *   npm install @supabase/supabase-js
 *
 * Add to frontend/.env.local:
 *   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
 *
 * The client is a singleton — safe to import anywhere in the app.
 */

import { createClient, SupabaseClient, RealtimeChannel } from "@supabase/supabase-js";

const SUPABASE_URL      = process.env.NEXT_PUBLIC_SUPABASE_URL      ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

function makeClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

export const supabase: SupabaseClient | null = makeClient();

// ── Shared types (mirror mobile/src/lib/supabase.ts) ────────────────────────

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
  totalElapsed?: number;
  sceneMode?: boolean;
}

export interface GenerationJobRow {
  id: string;
  world_id: number | null;
  status: string;
  pipeline: PipelineData | null;
  source_image_path: string | null;
  cutout_image_path: string | null;
  pipeline_started_at: string | null;
  created_at: string;
}

// ── Realtime helpers ────────────────────────────────────────────────────────

/**
 * Subscribe to pipeline lifecycle events on `generation_jobs`.
 *
 * - `onInsert(job)` fires when a new pipeline job is created (mobile pipeline start)
 * - `onUpdate(job)` fires after each step update, image upload, or finalization
 *
 * Returns an unsubscribe function.
 */
export function subscribeToPipelineUpdates(
  onInsert: (job: GenerationJobRow) => void,
  onUpdate: (job: GenerationJobRow) => void,
): () => void {
  if (!supabase) return () => {};

  const channel: RealtimeChannel = supabase
    .channel("pipeline_updates")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "generation_jobs" },
      (payload) => onInsert(payload.new as GenerationJobRow),
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "generation_jobs" },
      (payload) => onUpdate(payload.new as GenerationJobRow),
    )
    .subscribe();

  return () => {
    supabase!.removeChannel(channel);
  };
}

// ── Storage helpers ─────────────────────────────────────────────────────────

/**
 * Resolve a Supabase Storage path (e.g. `{jobId}/source.jpg`) to a public URL.
 * The pipeline-images bucket is public — no auth needed.
 */
export function getPipelineImageUrl(path: string | null): string | null {
  if (!supabase || !path) return null;
  const { data } = supabase.storage.from("pipeline-images").getPublicUrl(path);
  return data.publicUrl || null;
}

/**
 * Resolve a pipeline image path to a public URL.
 * The pipeline-images bucket is public, so no signed URL is needed.
 * Format: https://<project>.supabase.co/storage/v1/object/public/pipeline-images/<path>
 */
export async function fetchPipelineImageBlob(path: string | null): Promise<string | null> {
  if (!supabase || !path) return null;
  const { data } = supabase.storage.from("pipeline-images").getPublicUrl(path);
  return data.publicUrl || null;
}

// ── Pipeline query helpers ─────────────────────────────────────────────────

/**
 * Fetch the pipeline job for a specific completed world.
 * Returns the most recent generation_job row matching the world_id.
 * Uses a list request (no .maybeSingle()) to avoid 406 when no row exists.
 */
export async function fetchPipelineForWorld(worldId: number): Promise<GenerationJobRow | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("generation_jobs")
      .select("*")
      .eq("world_id", worldId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error || !Array.isArray(data) || data.length === 0) return null;
    return data[0] as GenerationJobRow;
  } catch {
    return null;
  }
}

/**
 * Fetch all pipeline jobs (for aggregate stats and origin badges).
 * Returns newest first, limited to 100 for performance.
 */
export async function fetchAllPipelineJobs(): Promise<GenerationJobRow[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from("generation_jobs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error || !data) return [];
    return data as GenerationJobRow[];
  } catch {
    return [];
  }
}

// ── Legacy ──────────────────────────────────────────────────────────────────

/** @deprecated Use subscribeToPipelineUpdates instead */
export function subscribeToNewJobs(
  onInsert: (worldId: number | null) => void
): () => void {
  if (!supabase) return () => {};

  const channel: RealtimeChannel = supabase
    .channel("generation_jobs_inserts")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "generation_jobs" },
      (payload) => {
        const worldId = (payload.new as { world_id?: number }).world_id ?? null;
        onInsert(worldId);
      }
    )
    .subscribe();

  return () => {
    supabase!.removeChannel(channel);
  };
}
