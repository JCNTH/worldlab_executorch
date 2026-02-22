# WorldGen — Implementation Plan

> Concise reference for the full phone-to-dashboard pipeline.

---

## Architecture Overview

```
Ray-Ban Meta Glasses
        │  (photo saved to Camera Roll)
        ▼
iPhone (Expo RN App — Expo SDK 54, New Architecture)
  ├── expo-media-library watcher  → detects new Ray-Ban photos
  ├── ExecuTorch On-Device ML (react-native-executorch v0.5.10)
  │     ├── SSD-MobileNet V3 Large  (~10 MB)  → auto-detect person
  │     ├── Llama 3.2 1B            (~800 MB) → generate creative world prompts
  │     └── Whisper tiny EN          (~40 MB)  → transcribe voice descriptions
  ├── ExecuTorch SAM 2 (custom Swift native module)
  │     ├── sam2_image_encoder.pte  (ViT-Tiny, ~22 MB, ANE ~180ms)
  │     └── sam2_mask_decoder.pte  (lightweight,  ~4 MB, XNNPACK ~8ms)
  │         → auto-detect OR tap to isolate subject, produce transparent-BG PNG
  └── Upload cutout + world preset (AI or hardcoded)
        │
        ▼
FastAPI Backend (localhost:8024)
  ├── POST /upload/image  → accepts PNG, returns media_asset_id
  ├── POST /worlds        → triggers WorldLabs Marble API
  └── GET  /worlds/{id}/stream  (SSE stream)
        │
        ▼
WorldLabs Marble API
  (Marble 0.1-mini / 0.1-plus)
  → async generation → 3D Gaussian Splat scene
        │
        ▼
Next.js Dashboard (localhost:3000)
  └── SparkJS SplatViewer (.spz) / model-viewer (GLB) fallback
      SSE hook → shows live progress → renders splat
```

---

## Phone → Dashboard Data Flow

| Step | What happens | Key detail |
|------|-------------|------------|
| 1 | Ray-Ban saves photo to Camera Roll | "Ray-Ban Meta" album |
| 2 | `expo-media-library` onChange fires | filtered by `albumId` |
| 3 | `sam2.encodeImage(uri)` + `detectPersonCenter(uri)` | SAM 2 encode + SSD auto-detect **in parallel** |
| 4a | **SSD finds person** → auto-feed center to SAM 2 | No manual tap needed! |
| 4b | **No person found** → user taps subject | normalised coords (0–1), fallback |
| 5 | `sam2.decodeMask(cx, cy)` → base64 PNG | ~8ms, reuses cached embedding |
| 6 | `sam2.applyMask(imageUri, mask)` → `file://` | Core Graphics .destinationIn composite |
| 7a | `detectObjects(uri)` → COCO labels | SSD-MobileNet, unique labels |
| 7b | [optional] `transcribeVoice()` → voice hint | Whisper tiny EN, 16kHz mono |
| 7c | `generateWorldPrompts(labels, hint)` → 5 prompts | Llama 3.2 1B, JSON array |
| 8 | User picks world preset (AI or hardcoded) | AI presets shown first |
| 9 | `api.uploadSegment(cutoutUri)` → `media_asset_id` | multipart PNG POST |
| 10 | `api.createWorld({ media_asset_id, text_prompt, model_version })` | returns `world.id` |
| 11 | `notifyWorldCreated(world_id)` | Supabase INSERT generation_jobs |
| 12 | Dashboard (SSE + Realtime) detects new world | auto-refreshes sidebar |
| 13 | WorldViewer renders 3D splat | SparkJS SplatViewer |

---

## Files — Built

### Mobile (`mobile/`)
| File | Purpose | Status |
|------|---------|--------|
| `app.json` | Expo config: newArchEnabled, iOS 17+, permissions | ✅ Done |
| `metro.config.js` | `.pte`/`.bin` asset extensions | ✅ Done |
| `app/_layout.tsx` | Root layout with ExecuTorchProvider | ✅ Done |
| `app/index.tsx` | Main route → CameraScreen | ✅ Done |
| `src/screens/CameraScreen.tsx` | Camera → ModelSetupScreen gate → SegmentScreen + Ray-Ban watcher | ✅ Done |
| `src/screens/SegmentScreen.tsx` | SSD auto-detect → SAM 2 → Llama prompts → Whisper voice → generate | ✅ Done |
| `src/screens/ModelSetupScreen.tsx` | First-launch model download progress UI | ✅ Done |
| `src/lib/execuTorchModels.tsx` | ExecuTorchProvider: useLLM + useObjectDetection + useSpeechToText | ✅ Done |
| `src/lib/api.ts` | `sam2` object, `WORLD_PRESETS`, `MODEL_CONFIG`, `DynamicWorldPreset` | ✅ Done |
| `src/lib/supabase.ts` | `notifyWorldCreated()` — Supabase Realtime insert | ✅ Done |
| `src/lib/raybanWatcher.ts` | `useRayBanWatcher` — media library photo detection | ✅ Done |
| `ios/ExecuTorchSAM2/ExecuTorchSAM2Module.swift` | Native SAM 2 via ExecuTorch (stubs active) | ✅ Done |
| `ios/ExecuTorchSAM2/ExecuTorchSAM2Module.m` | Obj-C bridge (`RCT_EXTERN_MODULE`) | ✅ Done |

### Backend (`backend/`)
| File | Purpose | Status |
|------|---------|--------|
| `main.py` | FastAPI app, CORS (env-var origins) | ✅ Done |
| `routers/worlds.py` | CRUD + SSE stream (per-iteration session) | ✅ Done |
| `routers/upload.py` | Magic-byte image validation | ✅ Done |
| `services/worldlabs.py` | Marble API client, per-poll retry | ✅ Done |
| `database/models.py` | SQLModel World + WorldAsset | ✅ Done |
| `models/requests.py` | Pydantic GenerateWorldRequest (SSRF guard, seed) | ✅ Done |

### Frontend (`frontend/src/`)
| File | Purpose | Status |
|------|---------|--------|
| `app/page.tsx` | Landing page (ParticleCanvas + GenerateCard + "View Dashboard →") | ✅ Done |
| `app/dashboard/page.tsx` | Dashboard + Supabase Realtime subscription | ✅ Done |
| `components/viewer/WorldViewer.tsx` | 3D splat renderer + SSE progress overlay | ✅ Done |
| `components/viewer/SplatViewer.tsx` | SparkJS + Three.js, rotation.x=π | ✅ Done |
| `components/viewer/GeneratingOrb.tsx` | WebGL raymarched sphere during generation | ✅ Done |
| `lib/api.ts` | REST client (worlds, upload, health) | ✅ Done |
| `lib/supabase.ts` | `subscribeToNewJobs()` — Realtime dashboard updates | ✅ Done |

---

## Remaining Work

| Priority | Task | Effort | Notes |
|----------|------|--------|-------|
| 🔴 High | Custom dev build (`expo prebuild`) | ~30min | Required: react-native-executorch needs native modules |
| 🔴 High | Whisper audio capture integration | ~2h | `@react-native-community/audio-api` → 16kHz Float32Array → `stt.transcribe()` |
| 🟡 Medium | SAM 2 production — bundle .pte in Xcode | ~2h | Download from Meta, `pod install`, uncomment Swift code |
| 🟡 Medium | Llama RAM guard | ~30min | Check `os.totalMemory`, hide Llama on <6GB devices |
| 🟡 Medium | Subject grouping in dashboard | ~3h | Group worlds by source cutout in sidebar |
| 🟢 Low | `EXPO_PUBLIC_API_BASE` auto-discovery | ~1h | Detect LAN IP automatically |
