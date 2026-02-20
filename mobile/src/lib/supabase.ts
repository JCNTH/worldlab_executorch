/**
 * Supabase client — mobile (Expo React Native)
 *
 * Used for:
 *   1. Writing a lightweight `generation_jobs` row when the mobile app triggers
 *      world generation.  This lets the web dashboard pick up the new world
 *      via Supabase Realtime without needing a separate WebSocket to the backend.
 *   2. Future: Supabase Storage for raw Ray-Ban photos and cutout PNGs.
 *
 * Setup:
 *   npm install @supabase/supabase-js
 *
 * Add to app.json → extra (or use .env with Expo's built-in EXPO_PUBLIC_ prefix):
 *   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
 *
 * The anon key is safe to ship in the app bundle — Supabase Row Level Security
 * should be enabled on the generation_jobs table.
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL      = process.env.EXPO_PUBLIC_SUPABASE_URL      ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

// Returns null if env vars are not configured (graceful degradation)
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
    auth: { persistSession: false },   // no auth session needed — anon RLS only
  });
}

export const supabase: SupabaseClient | null = makeClient();

// ── generation_jobs table helpers ────────────────────────────────────────────
//
// Schema (run in Supabase SQL Editor):
//
//   create table generation_jobs (
//     id          uuid primary key default gen_random_uuid(),
//     world_id    integer,          -- backend SQLite world.id
//     status      text default 'pending',
//     preset_id   text,             -- e.g. 'cyberpunk'
//     cutout_url  text,             -- Supabase Storage path (optional)
//     splat_url   text,             -- WorldLabs output URL (optional)
//     created_at  timestamptz default now()
//   );
//
//   -- Row Level Security: allow anon insert + select
//   alter table generation_jobs enable row level security;
//   create policy "anon can insert" on generation_jobs for insert with check (true);
//   create policy "anon can select" on generation_jobs for select using (true);

export interface GenerationJob {
  world_id:   number;
  preset_id?: string;
  status?:    string;
}

/**
 * Notify the dashboard that a new world was created.
 * Silently no-ops if Supabase is not configured.
 */
export async function notifyWorldCreated(job: GenerationJob): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("generation_jobs").insert(job);
  if (error) console.warn("[Supabase] notifyWorldCreated error:", error.message);
}
