# WorldGen — Implementation Plan

> Concise reference for the full phone-to-dashboard pipeline.

---

## Architecture Overview

```
Ray-Ban Meta Glasses
        │  (photo saved to Camera Roll)
        ▼
iPhone (Expo RN App)
  ├── expo-media-library watcher  → detects new Ray-Ban photos
  ├── ExecuTorch On-Device ML
  │     ├── sam2_image_encoder.pte  (ViT-Tiny, ~22 MB, ANE ~180ms)
  │     └── sam2_mask_decoder.pte  (lightweight,  ~4 MB, XNNPACK ~8ms)
  │         → tap to isolate subject, produce transparent-BG PNG
  └── Upload cutout + world preset
        │
        ▼
FastAPI Backend (localhost:8024)
  ├── POST /upload/image  → accepts PNG, returns media_asset_id
  ├── POST /worlds        → triggers WorldLabs Marble API
  └── GET  /worlds/{id}/events  (SSE stream)
        │
        ▼
WorldLabs Marble API
  (Marble 0.1-mini / 0.1-plus)
  → async generation → 3D Gaussian Splat scene
        │
        ▼
Next.js Dashboard (localhost:3000)
  └── model-viewer / <splat> renderer
      WorldViewer.tsx polls SSE → shows live progress → renders splat
```

---

## Phone → Dashboard Data Flow

| Step | What happens | Key detail |
|------|-------------|------------|
| 1 | Ray-Ban saves photo to Camera Roll | "Ray-Ban Meta" album |
| 2 | `expo-media-library` onChange fires | filtered by `albumId` |
| 3 | `sam2.encodeImage(uri)` | runs encoder once, caches embedding |
| 4 | User taps subject on screen | normalised coords (0–1) |
| 5 | `sam2.decodeMask(x, y)` → base64 PNG | ~8ms, reuses cached embedding |
| 6 | `sam2.applyMask(imageUri, mask)` → `file://` | Core Graphics .destinationIn composite |
| 7 | User picks world preset + taps Generate | 8 presets with rich Marble `text_prompt` |
| 8 | `api.uploadSegment(cutoutUri)` → `media_asset_id` | multipart PNG POST |
| 9 | `api.createWorld({ media_asset_id, text_prompt, model_version })` | returns `world.id` |
| 10 | App navigates to success screen | shows world name + deep-link |
| 11 | Dashboard (SSE) detects new world | `GET /worlds/{id}/events` streams status |
| 12 | WorldViewer renders 3D splat | `<model-viewer>` / `<splat>` element |

---

## Files — Already Built

### Mobile (`mobile/`)
| File | Purpose |
|------|---------|
| `src/screens/CameraScreen.tsx` | Full-screen camera → hands off to SegmentScreen |
| `src/screens/SegmentScreen.tsx` | Tap-to-segment UI, preset picker, world generation trigger |
| `src/lib/api.ts` | `sam2` object, `WORLD_PRESETS`, `api.uploadSegment/createWorld` |
| `ios/ExecuTorchSAM2/ExecuTorchSAM2Module.swift` | Native SAM 2 inference via ExecuTorch |
| `ios/ExecuTorchSAM2/ExecuTorchSAM2Module.m` | Obj-C bridge header (`RCT_EXTERN_MODULE`) |
| `ios/ExecuTorchSAM2/SETUP.md` | Podfile + model export instructions |

### Backend (`backend/`)
| File | Purpose |
|------|---------|
| `main.py` | FastAPI app, CORS (env-var origins) |
| `routers/worlds.py` | CRUD + SSE stream (per-iteration session) |
| `routers/upload.py` | Magic-byte image validation |
| `services/worldlabs.py` | Marble API client, per-poll retry |
| `database/models.py` | SQLModel World model |
| `models/requests.py` | Pydantic GenerateWorldRequest (SSRF guard, seed) |

### Frontend (`frontend/src/`)
| File | Purpose |
|------|---------|
| `app/page.tsx` | Landing page (ParticleCanvas + GenerateCard + **"View Dashboard →"** button) |
| `app/dashboard/page.tsx` | Dashboard shell (sidebar + WorldViewer + controls) |
| `components/viewer/WorldViewer.tsx` | 3D splat renderer + SSE progress overlay |
| `components/landing/GenerateCard.tsx` | Demo/Photo/Text generation card |
| `lib/api.ts` | REST client (worlds, upload, health) |

---

## Files — Still To Build

### 1. Ray-Ban Photo Auto-Detection (Mobile)
**New:** `mobile/src/lib/raybandWatcher.ts`
```
- expo-media-library: MediaLibrary.addChangeListener
- filter: album named "Ray-Ban Meta" (or "Meta View")
- on new asset → auto-trigger SegmentScreen
```

### 2. Supabase Cross-Device Sync
**New files:**
```
mobile/src/lib/supabase.ts      — @supabase/supabase-js client
frontend/src/lib/supabase.ts    — same client for web
backend/supabase_sync.py        — optional: mirror world rows to Supabase
```
**Supabase schema:**
```sql
create table generation_jobs (
  id            uuid primary key default gen_random_uuid(),
  world_id      integer,               -- matches backend SQLite id
  status        text,                  -- pending/processing/complete/failed
  cutout_url    text,                  -- Supabase Storage path
  preset_id     text,                  -- e.g. "cyberpunk"
  splat_url     text,                  -- WorldLabs output URL
  created_at    timestamptz default now()
);
```
**Supabase Storage buckets:**
```
cutouts/   — transparent-BG PNG cutouts (private)
photos/    — raw Ray-Ban photos (private)
```
**Realtime:** `supabase.channel('jobs').on('postgres_changes', ...)` → dashboard auto-refreshes when mobile triggers a new generation.

### 3. Dashboard Realtime Update (Frontend)
**Modify:** `frontend/src/app/dashboard/page.tsx`
```
- Add Supabase Realtime subscription
- On INSERT to generation_jobs → queryClient.invalidateQueries(["worlds"])
- Shows new world in sidebar without manual refresh
```

### 4. "Worlds for this Person" Grouping (Frontend)
**New:** `frontend/src/components/dashboard/SubjectGroup.tsx`
```
- Group worlds by subject cutout (same media_asset_id source)
- Show thumbnail strip of all worlds generated from same person
- "Generate another world" button pre-fills same cutout
```

---

## Libraries to Add

### Mobile
```bash
npx expo install expo-media-library     # Ray-Ban photo watcher
npm install @supabase/supabase-js       # cross-device sync
```
**iOS Podfile (already documented in SETUP.md):**
```ruby
pod 'ExecuTorch', '~> 0.3'
```

### Frontend
```bash
npm install @supabase/supabase-js       # Realtime dashboard updates
```

### Backend
```bash
pip install supabase                    # optional: mirror to Supabase
```

---

## ExecuTorch SAM 2 Setup (iOS)

1. `cd mobile/ios && pod install` (after adding ExecuTorch pod)
2. Download pre-exported `.pte` files from Meta's SAM 2 iOS demo:
   - `sam2_image_encoder.pte` (~22 MB) → ANE via CoreML backend
   - `sam2_mask_decoder.pte` (~4 MB) → XNNPACK
3. Drag both into Xcode under `WorldGenMobile/Models/`, check "Add to target"
4. In `ExecuTorchSAM2Module.swift`: uncomment `import ExecuTorch` and `Module(filePath:)` blocks

---

## Environment Variables

```bash
# Backend
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001
WORLDLABS_API_KEY=...
SUPABASE_URL=...           # optional
SUPABASE_SERVICE_KEY=...   # optional

# Frontend / Mobile
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
EXPO_PUBLIC_API_BASE=http://192.168.x.x:8024   # local network IP
```

---

## Priority Order

| Priority | Task | Effort |
|----------|------|--------|
| ✅ Done | ExecuTorch SAM 2 native module | — |
| ✅ Done | SegmentScreen + world presets | — |
| ✅ Done | "View Dashboard →" landing page button | — |
| ✅ Done | Ray-Ban watcher (`expo-media-library`) | — |
| ✅ Done | Supabase client files (mobile + frontend) | — |
| ✅ Done | Supabase Realtime on dashboard | — |
| 🔜 Later | Subject grouping in dashboard | ~3h |
| 🔜 Later | Production ExecuTorch pod + .pte bundle | ~2h |
