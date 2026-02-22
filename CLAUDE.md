# WorldGen — Claude Project Context

## What this app does
iPhone photo (or Ray-Ban Meta glasses) → SAM 2 on-device segmentation (CoreML) → subject cutout → WorldLabs Marble API → explorable 3D Gaussian Splat world. Viewable on the web dashboard.

## Stack
| Layer | Tech |
|-------|------|
| Frontend | Next.js 15.1.7 · React 19 · TypeScript · TanStack Query v5 |
| Backend | FastAPI · SQLite · SQLModel · httpx |
| Mobile | Expo SDK 54 · React Native 0.81 · React 19 · expo-router 6 · New Architecture |
| On-device ML | react-native-executorch (SSD-MobileNet, Whisper tiny, CLIP ViT-B/32, SmolLM2 135M) + SAM 2 (Swift native, CoreML) + ImageMasker (Core Image) |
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

### Mobile (`mobile/`)
| File | Role |
|------|------|
| `app/_layout.tsx` | Root layout — wraps all routes with `ExecuTorchProvider` |
| `app/index.tsx` | Main route → CameraScreen |
| `src/screens/CameraScreen.tsx` | Camera preview → ModelSetupScreen gate → SegmentScreen; Ray-Ban watcher |
| `src/screens/SegmentScreen.tsx` | SSD auto-detect → SAM 2 segment → SmolLM2 prompt gen → Whisper voice → world create |
| `src/screens/ModelSetupScreen.tsx` | First-launch download progress (4 bars: SSD, Whisper, CLIP, SmolLM2) |
| `src/lib/execuTorchModels.tsx` | `ExecuTorchProvider` context — useLLM, useObjectDetection, useSpeechToText, useImageEmbeddings |
| `src/lib/api.ts` | REST client + `sam2` object + `WORLD_PRESETS` + `MODEL_CONFIG` |
| `src/lib/supabase.ts` | `notifyWorldCreated()` — inserts to generation_jobs after world created |
| `src/lib/raybanWatcher.ts` | `useRayBanWatcher` hook — watches media library for Ray-Ban photos |
| `ios/WorldGen/SAM2Module.swift` | Native SAM 2 via CoreML (3 .mlpackage models); stubs work without models |
| `ios/WorldGen/SAM2Module.m` | Obj-C bridge (`RCT_EXTERN_MODULE`) |
| `app.json` | Expo config: `newArchEnabled`, iOS 17+, permissions |
| `metro.config.js` | Adds `.pte`/`.bin` asset extensions for ExecuTorch models |

## WorldLabs API essentials
- **Auth header**: `WLT-Api-Key: <key>` (not Bearer)
- **Generate**: `POST /marble/v1/worlds:generate` → `{ operation_id: "<uuid>" }`
- **Poll**: `GET /marble/v1/operations/{operation_id}` → `{ done: bool, response: {...} }`
- **Upload**: `POST /marble/v1/media-assets:prepare_upload` → `{ upload_url, media_asset_id }` then `PUT upload_url`
- **Splat URLs**: `operation.response.assets.splats.spz_urls` is a **dict** `{ "100k": url, "500k": url, "full_res": url }` — not an array
- **list_worlds must include assets** — dashboard uses worlds from list; SplatViewer needs splat URLs
- **Thumbnail**: `operation.response.assets.thumbnail_url` (top-level in assets, not nested)

## ExecuTorch on-device models

### react-native-executorch (v0.5.15)
Four models via JS hooks, initialised once in `ExecuTorchProvider`:
| Model | Hook | Size | Purpose |
|-------|------|------|---------|
| SSD-MobileNet V3 Large | `useObjectDetection(SSDLITE_320_MOBILENET_V3_LARGE)` | ~10 MB | Auto-detect person (91 COCO classes) |
| Whisper tiny EN | `useSpeechToText(WHISPER_TINY_EN)` | ~40 MB | Transcribe voice world descriptions |
| CLIP ViT-B/32 | `useImageEmbeddings(CLIP_VIT_BASE_PATCH32_IMAGE)` | ~88 MB | Scene understanding / anchor matching |
| SmolLM2 135M | `useLLM(SMOLLM2_1_135M)` | ~258 MB | Generate creative world prompts |

**IMPORTANT**: Do NOT use a custom YOLO11n.pte for `useObjectDetection`. YOLO11n causes `OperatorMissing` (error 20) — its ops aren't in the RNE runtime, and its output format (`[1,84,8400]` single tensor) is incompatible with SSD's 3-tensor layout (bboxes/scores/labels). No YOLO model works with RNE currently. RF-DETR planned for RNE v0.8.0.

**IMPORTANT**: ExecuTorch `Method::execute()` is NOT thread-safe for the same instance. NEVER call `detector.forward()` concurrently (e.g. via `Promise.all`). Use the single `detectAndLocate()` function that runs SSD once and derives both detections and person center from the same results. Concurrent calls cause `InvalidState` (error 2).

**IMPORTANT**: For SmolLM2, use the bf16 ORIGINAL constant (`SMOLLM2_1_135M`), NOT the quantized variant. The 8da4w quantization inflates small models — 135M quantized = 535 MB vs bf16 = 258 MB. The 360M quantized = 1.3 GB and causes OOM crashes.

Sequential loading: SSD + Whisper + CLIP load first; SmolLM2 unlocks only after all three are `isReady` (prevents OOM on <6GB devices).

Requires: Expo SDK 54, New Architecture, iOS 17+, custom dev build (not Expo Go).
Models auto-download on first launch, cached after. `ModelSetupScreen` shows progress.
Graceful degradation: SSD not ready → manual tap; SmolLM2 not ready → hardcoded presets; Whisper not ready → mic hidden.

### SAM 2 (custom Swift native module — CoreML)
Three `.mlpackage` models (bundled into Xcode target, compiled to `.mlmodelc` at build time):
- `SAM2_1TinyImageEncoderFLOAT16.mlpackage` — image encoder (~180ms, ANE-accelerated)
- `SAM2_1TinyPromptEncoderFLOAT16.mlpackage` — prompt encoder (~5ms)
- `SAM2_1TinyMaskDecoderFLOAT16.mlpackage` — mask decoder (~5ms, falls back to GPU/CPU — `conv_transpose` can't compile on ANE)

**Xcode build**: Models MUST be in **Compile Sources** (NOT Copy Bundle Resources). Xcode's `coremlcompiler` compiles `.mlpackage` → `.mlmodelc` at build time and places them in the app bundle. `SAM2Module.swift` searches for `.mlmodelc` first, falls back to `.mlpackage`.

**Xcode pbxproj**: `SAM2Module.swift`, `SAM2Module.m`, AND the 3 `.mlpackage` files must all be in the pbxproj with `path = WorldGen/...` file references. If they're on disk but not in pbxproj, the native module won't be compiled/linked.

**CoreML input types** (critical — wrong types crash at runtime):
- Image encoder `image` input: **Image type** → pass `CVPixelBuffer` via `MLFeatureValue(pixelBuffer:)`. Do NOT pass `MLMultiArray` — CoreML handles normalization internally.
- Prompt encoder inputs: `points` (not `coords`!) `[1, n, 2]` float32 + `labels` `[1, n]` int32.
- Prompt encoder outputs: `sparse_embedding`/`sparse_embeddings`, `dense_embedding`/`dense_embeddings` (try both — varies by model export).
- Mask decoder inputs (ALL required): `image_embedding`, `sparse_embedding` (singular), `dense_embedding` (singular), `feats_s0`, `feats_s1`. NOT `high_res_feats_0`/`high_res_feats_1`.

**Mask decoder ANE warning**: `conv_transpose` compilation failure on ANE is expected and non-blocking — CoreML falls back to GPU/CPU automatically.

SAM 2 is NOT in react-native-executorch (roadmapped) — both runtimes coexist.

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

SegmentScreen (all on-device until step 5):
  1. sam2.encodeImage(uri)              → ExecuTorch SAM 2 encoder, cached embedding
  2. detectPersonCenter(uri)            → SSD-MobileNet auto-detects person bbox → center
     ├─ person found → auto-feed center to SAM 2 (no tap!)
     └─ no person   → fall back to manual tap
  3. sam2.decodeMask(cx, cy)            → ExecuTorch SAM 2 decoder, base64 PNG mask
  4. sam2.applyMask(uri, mask)          → Core Graphics composite, transparent PNG
  4b. detectObjects(uri) → labels       → SSD-MobileNet, all COCO labels
  4c. [optional] transcribeVoice()      → Whisper tiny, user voice hint
  4d. generateWorldPrompts(labels,hint) → SmolLM2 135M, 5 creative scene prompts
  5. api.uploadSegment(cutout)          → POST /upload/image → media_asset_id
  6. api.createWorld({...})             → POST /worlds → world.id
  7. notifyWorldCreated(world_id)       → Supabase INSERT generation_jobs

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
2. **SAM 2 production validation** — clean Xcode build to verify .mlpackage → .mlmodelc pipeline works end-to-end on device
3. **`EXPO_PUBLIC_API_BASE` discovery** — auto-detect LAN IP vs manual .env entry
4. **Whisper audio capture** — integrate `react-native-audio-api` for 16kHz mono recording (placeholder in SegmentScreen)
5. **SmolLM2 RAM guard** — check `os.totalMemory`; disable SmolLM2 on <6GB devices, show hardcoded presets only
6. **Custom dev build** — `npx expo prebuild --clean && cd ios && pod install` (required for react-native-executorch)
