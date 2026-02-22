-- WorldGen pipeline transparency migration
-- Creates generation_jobs table (if not exists) with all required columns,
-- RLS policies, storage bucket, and Realtime publication.

-- 1. Create generation_jobs table
CREATE TABLE IF NOT EXISTS generation_jobs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id    integer,
  status      text DEFAULT 'pending',
  preset_id   text,
  cutout_url  text,
  splat_url   text,
  created_at  timestamptz DEFAULT now()
);

-- 2. Add pipeline transparency columns
ALTER TABLE generation_jobs
  ADD COLUMN IF NOT EXISTS pipeline             jsonb       DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS source_image_path    text,
  ADD COLUMN IF NOT EXISTS cutout_image_path    text,
  ADD COLUMN IF NOT EXISTS pipeline_started_at  timestamptz;

-- 3. Enable Row Level Security
ALTER TABLE generation_jobs ENABLE ROW LEVEL SECURITY;

-- 4. RLS policies
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'generation_jobs' AND policyname = 'anon can insert'
  ) THEN
    CREATE POLICY "anon can insert" ON generation_jobs
      FOR INSERT WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'generation_jobs' AND policyname = 'anon can select'
  ) THEN
    CREATE POLICY "anon can select" ON generation_jobs
      FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'generation_jobs' AND policyname = 'anon can update pipeline'
  ) THEN
    CREATE POLICY "anon can update pipeline" ON generation_jobs
      FOR UPDATE USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 5. Storage bucket for pipeline images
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

-- 6. Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE generation_jobs;
