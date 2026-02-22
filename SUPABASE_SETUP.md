# Supabase Setup for WorldGen Pipeline Transparency

## Context

WorldGen uses Supabase for two things:
1. **Realtime pipeline updates** — the mobile app INSERTs a `generation_jobs` row when the on-device ML pipeline starts, then UPDATEs it after each step. The web dashboard subscribes to these Realtime events and renders a live PipelineCard.
2. **Image storage** — source photos and cutout PNGs are uploaded to a `pipeline-images` Storage bucket so the dashboard can display them.

## Project Details

- **Supabase Project URL**: `https://fgzlsotzejhfxwiotusg.supabase.co`
- **Anon Key**: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s`

## What Needs to Be Done

### 1. Run the Database Migration

The `generation_jobs` table already exists but needs new columns. Run this SQL in the Supabase SQL Editor:

```sql
-- Add pipeline transparency columns
ALTER TABLE generation_jobs
  ADD COLUMN IF NOT EXISTS pipeline jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS source_image_path text,
  ADD COLUMN IF NOT EXISTS cutout_image_path text,
  ADD COLUMN IF NOT EXISTS pipeline_started_at timestamptz;
```

### 2. Create RLS Policy for Updates

The mobile app uses the anon key to UPDATE rows (fire-and-forget step updates during the pipeline). An UPDATE policy is needed:

```sql
-- Allow anon to update generation_jobs (pipeline step updates)
CREATE POLICY "anon can update pipeline" ON generation_jobs
  FOR UPDATE USING (true) WITH CHECK (true);
```

### 3. Create the Storage Bucket

Source photos and cutout PNGs are uploaded to a public bucket called `pipeline-images`:

```sql
-- Create the pipeline-images storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('pipeline-images', 'pipeline-images', true)
ON CONFLICT (id) DO NOTHING;

-- Allow anon to upload to pipeline-images
CREATE POLICY "anon upload pipeline" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'pipeline-images');

-- Allow anyone to read from pipeline-images (public bucket)
CREATE POLICY "anon read pipeline" ON storage.objects
  FOR SELECT USING (bucket_id = 'pipeline-images');
```

### 4. Enable Realtime for the Table

The web dashboard subscribes to `postgres_changes` events (INSERT + UPDATE) on `generation_jobs`. The table must be added to the Realtime publication:

```sql
ALTER PUBLICATION supabase_realtime ADD TABLE generation_jobs;
```

### 5. All SQL Combined (Run This)

Here's everything in one block — safe to run multiple times (all statements are idempotent):

```sql
-- 1. Add columns
ALTER TABLE generation_jobs
  ADD COLUMN IF NOT EXISTS pipeline jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS source_image_path text,
  ADD COLUMN IF NOT EXISTS cutout_image_path text,
  ADD COLUMN IF NOT EXISTS pipeline_started_at timestamptz;

-- 2. RLS for updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'generation_jobs' AND policyname = 'anon can update pipeline'
  ) THEN
    CREATE POLICY "anon can update pipeline" ON generation_jobs
      FOR UPDATE USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 3. Storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('pipeline-images', 'pipeline-images', true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'objects' AND policyname = 'anon upload pipeline'
  ) THEN
    CREATE POLICY "anon upload pipeline" ON storage.objects
      FOR INSERT WITH CHECK (bucket_id = 'pipeline-images');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'objects' AND policyname = 'anon read pipeline'
  ) THEN
    CREATE POLICY "anon read pipeline" ON storage.objects
      FOR SELECT USING (bucket_id = 'pipeline-images');
  END IF;
END $$;

-- 4. Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE generation_jobs;
```

## Verification Checklist

After running the SQL, verify:

- [ ] **Table Editor → `generation_jobs`**: Columns `pipeline` (jsonb), `source_image_path` (text), `cutout_image_path` (text), `pipeline_started_at` (timestamptz) exist
- [ ] **Authentication → Policies → `generation_jobs`**: Policy "anon can update pipeline" exists for UPDATE
- [ ] **Storage → Buckets**: `pipeline-images` bucket exists and is marked Public
- [ ] **Storage → Policies**: "anon upload pipeline" (INSERT) and "anon read pipeline" (SELECT) exist
- [ ] **Database → Publications** (or Replication): `generation_jobs` is listed under `supabase_realtime`

## Quick Smoke Test via REST API

Test that the anon key can INSERT and read from `generation_jobs`:

```bash
# INSERT a test row
curl -X POST "https://fgzlsotzejhfxwiotusg.supabase.co/rest/v1/generation_jobs" \
  -H "apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s" \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s" \
  -H "Content-Type: application/json" \
  -H "Prefer: return=representation" \
  -d '{
    "status": "processing",
    "pipeline": {
      "steps": [
        {"id": "encode", "label": "Image encoded", "model": "SAM 2", "status": "done", "elapsed": 200},
        {"id": "detect", "label": "3 objects", "model": "SSD", "status": "active", "elapsed": null}
      ],
      "sceneMode": false
    },
    "pipeline_started_at": "2026-02-21T12:00:00Z"
  }'

# Expected: 201 with the inserted row JSON including an `id` UUID
```

```bash
# UPDATE the test row (replace <ID> with the UUID from above)
curl -X PATCH "https://fgzlsotzejhfxwiotusg.supabase.co/rest/v1/generation_jobs?id=eq.<ID>" \
  -H "apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s" \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s" \
  -H "Content-Type: application/json" \
  -d '{"status": "complete", "pipeline": {"steps": [{"id": "encode", "label": "Image encoded", "model": "SAM 2", "status": "done", "elapsed": 200}], "totalElapsed": 4200}}'

# Expected: 200 or 204 (no error)
```

```bash
# SELECT to verify
curl "https://fgzlsotzejhfxwiotusg.supabase.co/rest/v1/generation_jobs?select=id,status,pipeline&order=created_at.desc&limit=3" \
  -H "apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s"

# Expected: JSON array with your test row showing pipeline JSONB data
```

```bash
# Clean up test row (replace <ID>)
curl -X DELETE "https://fgzlsotzejhfxwiotusg.supabase.co/rest/v1/generation_jobs?id=eq.<ID>" \
  -H "apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZnemxzb3R6ZWpoZnh3aW90dXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MTU3MjQsImV4cCI6MjA4NzE5MTcyNH0.FaFCTHm-pj1o3p7XgOz8dhLgbKgdhmgdZyOOVol_G1s"
```

## Expected Table Schema After Migration

```
generation_jobs
├── id                    uuid (PK, default gen_random_uuid())
├── world_id              integer (nullable)
├── preset_id             text (nullable)
├── status                text (nullable)
├── pipeline              jsonb (default '{}')      ← NEW
├── source_image_path     text (nullable)            ← NEW
├── cutout_image_path     text (nullable)            ← NEW
├── pipeline_started_at   timestamptz (nullable)     ← NEW
├── created_at            timestamptz (default now())
└── ...any other existing columns
```

## Pipeline JSONB Shape

This is what the `pipeline` column looks like when fully populated:

```json
{
  "steps": [
    { "id": "encode",   "label": "Image encoded",      "model": "SAM 2",   "status": "done", "elapsed": 200 },
    { "id": "detect",   "label": "3 objects detected",  "model": "SSD",     "status": "done", "elapsed": 48 },
    { "id": "clip",     "label": "Scene analysed",      "model": "CLIP",    "status": "done", "elapsed": 102 },
    { "id": "segment",  "label": "Subject segmented",   "model": "SAM 2",   "status": "done", "elapsed": 350 },
    { "id": "prompt",   "label": "World prompt",        "model": "SmolLM2", "status": "done", "elapsed": 1200 },
    { "id": "upload",   "label": "Uploaded",            "model": "API",     "status": "done", "elapsed": 800 },
    { "id": "generate", "label": "World created",       "model": "Marble",  "status": "done", "elapsed": 35000 }
  ],
  "detections": [
    { "bbox": { "x1": 0.3, "y1": 0.1, "x2": 0.7, "y2": 0.9 }, "label": "person", "score": 0.92 }
  ],
  "clip": {
    "sceneType": "outdoor",
    "confidence": 0.87,
    "visualContext": "A person standing in a forest clearing with sunlight filtering through trees"
  },
  "prompt": "A vibrant enchanted forest with dappled sunlight, ancient trees, and a mystical clearing...",
  "totalElapsed": 4200,
  "sceneMode": false
}
```

## Data Flow

```
Mobile (Expo React Native)          Supabase                         Web Dashboard (Next.js)
──────────────────────────          ────────                         ───────────────────────
Pipeline START ──────────────────→  INSERT generation_jobs ─────────→ subscribeToPipelineUpdates(onInsert)
  + uploadPipelineImage(source)     (status: processing,              → PipelineCard appears
                                     pipeline: {steps: [...]})        → Source image loads from Storage

After each step ─────────────────→  UPDATE pipeline JSONB ──────────→ subscribeToPipelineUpdates(onUpdate)
  updatePipelineStep(jobId,          (step status → done,              → Step animates ✓ with elapsed time
    stepId, {status, elapsed},        extras merged)                   → Detection boxes appear (SVG overlay)
    {detections/clip/prompt})                                          → CLIP analysis appears
                                                                       → Cutout thumbnail appears
  + uploadPipelineImage(cutout)     UPDATE cutout_image_path          → Generated prompt appears

Pipeline END ────────────────────→  UPDATE world_id + status ───────→ onUpdate: status === "complete"
  finalizePipelineJob(jobId,         (status: complete/failed,         → 3s delay → auto-navigate to
    worldId, status, totalElapsed)    totalElapsed)                      /dashboard/{worldId}
```

## Files That Use Supabase

| File | Role |
|------|------|
| `mobile/src/lib/supabase.ts` | Mobile Supabase client. Creates pipeline jobs, updates steps, uploads images. All fire-and-forget (not awaited). |
| `mobile/src/screens/SegmentScreen.tsx` | Calls the supabase functions after each pipeline step in `runPipeline()` and `handlePhotoTap()`. |
| `frontend/src/lib/supabase.ts` | Web Supabase client. `subscribeToPipelineUpdates()` for Realtime, `getPipelineImageUrl()` for Storage. |
| `frontend/src/app/dashboard/page.tsx` | Subscribes to pipeline updates, renders PipelineCard during processing, auto-navigates on completion. |
| `frontend/src/components/viewer/PipelineCard.tsx` | Renders source image with SVG detection boxes, step timeline, CLIP analysis, cutout thumbnail, and generated prompt. |
