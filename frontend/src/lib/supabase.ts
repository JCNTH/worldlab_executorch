/**
 * Supabase client — web (Next.js)
 *
 * Used for:
 *   Supabase Realtime subscription in the dashboard.  When the mobile app
 *   inserts a row into `generation_jobs`, the dashboard's Realtime channel
 *   fires and triggers a TanStack Query refetch — so new worlds appear
 *   automatically without the user refreshing.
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

// ── Realtime helper ──────────────────────────────────────────────────────────

/**
 * Subscribe to new rows in `generation_jobs`.
 * Calls `onInsert(worldId)` whenever a mobile device triggers a new generation.
 * Returns an unsubscribe function — call it on component cleanup.
 *
 * No-ops (returns a no-op cleanup) if Supabase is not configured.
 *
 * @example
 * useEffect(() => {
 *   const unsub = subscribeToNewJobs((worldId) => {
 *     queryClient.invalidateQueries({ queryKey: ["worlds"] });
 *     if (worldId) setSelectedId(worldId);
 *   });
 *   return unsub;
 * }, []);
 */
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
