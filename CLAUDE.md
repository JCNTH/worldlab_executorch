# WorldGen — Claude Project Context

## What this app does
iPhone photo (or Ray-Ban Meta glasses) → ExecuTorch SAM 2 on-device segmentation → subject cutout → WorldLabs Marble API → explorable 3D Gaussian Splat world. Viewable on the web dashboard.

## Stack
| Layer | Tech |
|-------|------|
| Frontend | Next.js 15.1.7 · React 19 · TypeScript · TanStack Query v5 |
| Backend | FastAPI · SQLite · SQLModel · httpx |
| Mobile | Expo SDK 51 · React Native 0.74 · expo-router |
| On-device ML | ExecuTorch SAM 2 (Swift native module, stubs in dev) |
| 3D viewer | SparkJS SplatViewer (.spz Gaussian Splat) + model-viewer fallback (GLB) |
| Cross-device sync | Supabase Realtime (optional — graceful no-op without keys) |

## Hard rules (never change)
- **Frontend: inline styles only.** `const C = { ... }` palette per component. No Tailwind utility classes in JSX.
- **No `next/font`** — causes preload issues. Use CSS `@import` in `globals.css` (DM Sans from Google Fonts).
- **WorldLabs model name strings**: `"Marble 0.1-mini"` / `"Marble 0.1-plus"` (capital M, space). Wrong casing breaks the API.
- **React Native FormData uploads**: never set `Content-Type: multipart/form-data` manually — omit the header so React Native auto-adds the boundary.
- **CORS**: `ALLOWED_ORIGINS` env var drives the allowed origins list (not wildcard + credentials).
- **SSE sessions**: open a fresh SQLModel `Session` per loop iteration in `_events()`, release before `asyncio.sleep()` — prevents SQLite write contention.
- **`datetime.utcnow()` is deprecated** (Python 3.12+). Use `_now()` helper: `datetime.now(timezone.utc).replace(tzinfo=None)`.

## Run
```bash
# Backend (port 8024)
cd backend && uvicorn main:app --reload --port 8024

# Frontend (port 3000)
cd frontend && npm run dev

# Mobile
cd mobile && npx expo start --ios
```

## Key file map

### Backend (`backend/`)
| File | Role |
|------|------|
| `main.py` | FastAPI app, CORS, lifespan (creates DB tables) |
| `routers/worlds.py` | CRUD + SSE stream + background polling |
| `routers/upload.py` | Multipart image → WorldLabs signed-URL two-step upload |
| `routers/health.py` | `/health` → `{ worldlabs_key_set: bool }` |
| `services/worldlabs.py` | WorldLabs Marble API client (generate, poll, extract_assets) |
| `database/models.py` | `World` + `WorldAsset` SQLModel tables |
| `database/session.py` | Engine, `get_session` dep, `create_db_and_tables` |
| `models/requests.py` | `GenerateWorldRequest` (Pydantic, SSRF guard on image_uri) |

### Frontend (`frontend/src/`)
| File | Role |
|------|------|
| `app/page.tsx` | Landing page (dark, ParticleCanvas, GenerateCard, "View Dashboard →" button) |
| `app/dashboard/page.tsx` | Dashboard (sidebar + WorldViewer + GenerationPanel + Supabase Realtime) |
| `lib/api.ts` | REST client for backend |
| `lib/supabase.ts` | Supabase client + `subscribeToNewJobs()` (optional, null-safe) |
| `hooks/useWorldStream.ts` | SSE hook — connects to `/worlds/{id}/stream`, updates TanStack Query cache |
| `components/viewer/WorldViewer.tsx` | 3D viewer: SplatViewer (.spz) > model-viewer (GLB) > thumbnail |
| `components/viewer/SplatViewer.tsx` | Raw Three.js + SparkJS — SplatMesh, SparkControls, rotation.x=π for orientation |
| `components/viewer/GeneratingOrb.tsx` | WebGL raymarched sphere during generation |
| `components/panels/WorldList.tsx` | Left sidebar world list |
| `components/panels/GenerationPanel.tsx` | Right panel: prompt input, upload, generate button |
| `components/landing/GenerateCard.tsx` | Landing generate card (demo/photo/text tabs) |
| `components/landing/ParticleCanvas.tsx` | Simplex noise particle background |

### Mobile (`mobile/src/`)
| File | Role |
|------|------|
| `screens/CameraScreen.tsx` | Camera preview → hands off to SegmentScreen; runs Ray-Ban watcher |
| `screens/SegmentScreen.tsx` | Tap-to-segment UI, world preset picker, generation trigger |
| `lib/api.ts` | REST client + `sam2` object + `WORLD_PRESETS` (8 presets) |
| `lib/supabase.ts` | `notifyWorldCreated()` — inserts to generation_jobs after world created |
| `lib/raybanWatcher.ts` | `useRayBanWatcher` hook — watches media library for Ray-Ban photos |
| `ios/ExecuTorchSAM2/ExecuTorchSAM2Module.swift` | Native SAM 2 via ExecuTorch; stubs work without .pte files |
| `ios/ExecuTorchSAM2/ExecuTorchSAM2Module.m` | Obj-C bridge (`RCT_EXTERN_MODULE`) |

## WorldLabs API essentials
- **Auth header**: `WLT-Api-Key: <key>` (not Bearer)
- **Generate**: `POST /marble/v1/worlds:generate` → `{ operation_id: "<uuid>" }`
- **Poll**: `GET /marble/v1/operations/{operation_id}` → `{ done: bool, response: {...} }`
- **Upload**: `POST /marble/v1/media-assets:prepare_upload` → `{ upload_url, media_asset_id }` then `PUT upload_url`
- **Splat URLs**: `operation.response.assets.splats.spz_urls` is a **dict** `{ "100k": url, "500k": url, "full_res": url }` — not an array
- **list_worlds must include assets** — dashboard uses worlds from list; SplatViewer needs splat URLs
- **Thumbnail**: `operation.response.assets.thumbnail_url` (top-level in assets, not nested)

## ExecuTorch SAM 2 (iOS)
Two `.pte` model files (bundled into Xcode target):
- `sam2_image_encoder.pte` — ~22 MB, runs on ANE via CoreML backend (~180ms)
- `sam2_mask_decoder.pte` — ~4 MB, runs on CPU via XNNPACK (~8ms)

Stubs are active by default. To activate production mode:
1. `cd mobile/ios && pod install` (add `pod 'ExecuTorch', '~> 0.3'` to Podfile)
2. Download pre-exported `.pte` files from Meta's SAM 2 iOS demo
3. Uncomment `import ExecuTorch` and `Module(filePath:)` blocks in the Swift file

## Environment variables
```bash
# backend/.env
WORLDLABS_API_KEY=...
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001  # default if unset

# frontend/.env.local
NEXT_PUBLIC_API_URL=http://localhost:8024
NEXT_PUBLIC_SUPABASE_URL=...       # optional
NEXT_PUBLIC_SUPABASE_ANON_KEY=...  # optional

# mobile/.env  (copy from mobile/.env.example)
EXPO_PUBLIC_API_BASE=http://192.168.x.x:8024  # your Mac's LAN IP
EXPO_PUBLIC_SUPABASE_URL=...       # optional
EXPO_PUBLIC_SUPABASE_ANON_KEY=...  # optional
```

## Supabase setup (optional — enables cross-device dashboard updates)
Run this SQL in the Supabase SQL Editor:
```sql
create table generation_jobs (
  id         uuid primary key default gen_random_uuid(),
  world_id   integer,
  status     text default 'pending',
  preset_id  text,
  cutout_url text,
  splat_url  text,
  created_at timestamptz default now()
);
alter table generation_jobs enable row level security;
create policy "anon can insert" on generation_jobs for insert with check (true);
create policy "anon can select" on generation_jobs for select using (true);
```

## End-to-end data flow
```
Ray-Ban Meta glasses
  → Camera Roll / "Ray-Ban Meta" album
  → useRayBanWatcher (expo-media-library) detects new asset
  → SegmentScreen opens automatically

SegmentScreen:
  1. sam2.encodeImage(uri)         → ExecuTorch encoder, cached embedding
  2. user taps subject             → normalised (x,y) 0–1
  3. sam2.decodeMask(x, y)         → ExecuTorch decoder, base64 PNG mask
  4. sam2.applyMask(uri, mask)     → Core Graphics composite, transparent PNG
  5. api.uploadSegment(cutout)     → POST /upload/image → media_asset_id
  6. api.createWorld({media_asset_id, text_prompt, model_version})
                                   → POST /worlds → world.id
  7. notifyWorldCreated(world_id)  → Supabase INSERT generation_jobs

Backend (POST /worlds):
  → worldlabs.generate_world()    → POST /marble/v1/worlds:generate → operation_id
  → _poll_and_persist (bg task)   → polls every 8s → extracts assets on done
  → WorldAsset rows saved in SQLite

Dashboard (Next.js):
  → Supabase Realtime INSERT fires → queryClient.invalidateQueries(["worlds"])
  → Sidebar shows new world immediately
  → useWorldStream SSE connects    → live "Generating…" progress overlay
  → on complete: full refetch (or SSE merges assets into cache), WorldViewer loads SplatViewer when splat asset exists
```

## SplatViewer orientation
WorldLabs .spz exports use a coordinate system that renders upside-down in Three.js. Fix: `splatMesh.rotation.x = Math.PI` in SplatViewer.

## Pending next steps
1. **Subject grouping** — group dashboard worlds by source cutout (same person, multiple worlds)
2. **ExecuTorch production** — bundle .pte files in Xcode, uncomment Swift production code
3. **`EXPO_PUBLIC_API_BASE` discovery** — auto-detect LAN IP vs manual .env entry
