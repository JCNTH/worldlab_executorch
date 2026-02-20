# WorldGen — Build Plan

## App Architecture (current)

```
/ (landing)          Dark hero page → ParticleCanvas + GenerateCard
                     On success → /dashboard?id={worldId}

/dashboard           3-column layout
  ├── WorldList      Left sidebar — world history, thumbnails, status
  ├── WorldViewer    Center — model-viewer (GLB) or particle canvas
  └── GenerationPanel Right — Demo/Photo/Video/Text tabs, Model, Seed

backend/             FastAPI + SQLite
  ├── POST /worlds   Trigger WorldLabs Marble generation
  ├── GET  /worlds/:id/stream   SSE real-time status
  └── POST /upload/image        Get media_asset_id UUID

mobile/              Expo React Native (iPhone)
  └── ExecuTorch preprocessing pipeline (to build)
```

---

## Phase 1 — Web App Polish (1–2 days)

| Task | File | Status |
|------|------|--------|
| Landing page + GenerateCard | `app/page.tsx`, `components/landing/` | ✅ Done |
| Dashboard 3-column layout | `app/dashboard/page.tsx` | ✅ Done |
| SSE real-time status stream | `hooks/useWorldStream.ts` | ✅ Done |
| model-viewer GLB 3D rendering | `WorldViewer.tsx` | ✅ Done |
| Toast notifications | `components/Toast.tsx` | ✅ Done |
| Video input tab | `GenerationPanel.tsx` | ✅ Done |
| World name + Seed control | `GenerationPanel.tsx` | ✅ Done |
| Share button (copy link) | `dashboard/page.tsx` | ⬜ Wire in |
| WorldLabs API key — set in `.env` | `backend/.env` | ⬜ Required to test |

---

## Phase 2 — ExecuTorch Mobile Pipeline (core differentiator)

Flow: `iPhone camera → ExecuTorch on-device → backend → WorldLabs → dashboard`

### 2a. Image Quality Gate (Fast, high-value)
- Model: **MobileNetV3** classifier (already ExecuTorch-optimized)
- What: Reject blurry / dark / low-quality images *before* sending to WorldLabs
- Why: Saves API calls; Marble quality is highly input-sensitive
- Output: `{ ok: bool, issues: string[] }` — show UI warning if not ok

### 2b. Depth Estimation Preprocessing (Highest quality impact)
- Model: **Depth Anything V2 Small** — exported to `.pte` via `torch.export` + `executorch.exir`
- What: Generate a companion depth map from the iPhone photo
- Why: Passing image + depth as `multi-image_prompt` with azimuth=0 gives Marble geometric priors
  → produces dramatically more accurate 3D reconstruction from a single photo
- Output: depth map PNG uploaded alongside the source image

### 2c. Multi-View Capture with Azimuth (Unique feature)
- No ML model needed — uses iPhone **IMU** (gyroscope + compass)
- What: Guide user to capture 4–8 images around a subject; tag each with azimuth angle
- Why: Marble's `multi-image_prompt` accepts `{ image_uri, azimuth_deg }[]` — this is its
  highest-quality input mode, and no other consumer app exposes it
- Output: `[{ media_asset_id, azimuth_deg: 0 }, { media_asset_id, azimuth_deg: 90 }, ...]`

### 2d. Subject Segmentation (Nice-to-have)
- Model: **FastSAM-s** on ExecuTorch (tap-to-segment)
- What: Tap a subject on iPhone → remove background → send clean cutout to Marble
- Why: Eliminates background noise from world generation

---

## Phase 3 — Backend Additions

| Endpoint | Purpose |
|----------|---------|
| `POST /worlds/:id/share` | Create a shareable read-only token |
| `GET  /share/:token` | Public world view (no auth) |
| `POST /upload/depth` | Accept depth map PNG from mobile |
| `POST /worlds` (update) | Pass `seed`, `multi_image_prompt` fields through to WorldLabs |

---

## Phase 4 — Gaussian Splat Rendering (Deferred)

WorldLabs outputs `.spz` format. Options:

| Approach | Library | Status |
|----------|---------|--------|
| GLB mesh (current) | `<model-viewer>` CDN | ✅ Working |
| Gaussian splat `.spz` | SparkJS (`@sparkjsdev/spark`) | Had webpack issues in Next 14; retry in Next 15 |
| Gaussian splat `.ply` | `gsplat` npm (Hugging Face) | Works, but WorldLabs outputs `.spz` not `.ply` |

**Recommendation:** Retry SparkJS with Next 15 webpack config after Phase 1 is stable.

---

## Immediate Next Steps (in order)

1. **Add `WORLDLABS_API_KEY`** to `backend/.env` — nothing works end-to-end without it
2. **Test landing → generate → dashboard** flow with a real API call
3. **Set up ExecuTorch iOS environment** — install `executorch` Python package, export Depth Anything V2 to `.pte`
4. **Wire share button** into dashboard header
5. **Retry SparkJS** with Next 15 webpack fix

---

## Key Constraints

- `next: 15.1.7` + `react: ^19.0.0` — do not downgrade
- No next/font — use `DM Sans` via CSS `@import` (in globals.css)
- Inline styles only — no Tailwind in JSX
- WorldLabs model names: `"Marble 0.1-mini"` | `"Marble 0.1-plus"` (capital M, space)
- Upload returns `media_asset_id` UUID — NOT a URL
- Python path: `/Users/julianng-thow-hing/miniconda3/bin/python3`
