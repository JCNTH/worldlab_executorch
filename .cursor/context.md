# WorldGen — Project Context for AI Assistants

## What this project is
A full-stack web + mobile app: take an iPhone photo → preprocess on-device with ExecuTorch → send to WorldLabs Marble API → receive a navigable 3D Gaussian Splat world → view in browser with SparkJS renderer.

## Repository
- GitHub: https://github.com/JCNTH/worldlab_executorch.git
- Local: /Users/julianng-thow-hing/Desktop/executorch/

## Running the project
```bash
# First time setup
cd /Users/julianng-thow-hing/Desktop/executorch
npm install
cd frontend && npm install && cd ..

# Backend Python deps (already installed in miniconda)
# Verify: python3 -c "import fastapi, sqlmodel, httpx, dotenv; print('OK')"

# Set API key
echo "WORLDLABS_API_KEY=wlt_..." > backend/.env

# Run both (predev kills ports 3000, 8024 if occupied)
npm run dev          # backend :8024, frontend :3000
```

## Directory map
```
executorch/
├── frontend/        Next.js 15 web app (port 3000)
│   └── src/
│       ├── app/           globals.css, layout.tsx, page.tsx, dashboard/page.tsx
│       ├── components/
│       │   ├── viewer/    WorldViewer.tsx, SplatViewer.tsx, GeneratingOrb.tsx, OrbHalo.tsx
│       │   ├── panels/    WorldList.tsx, GenerationPanel.tsx
│       │   └── landing/   ParticleCanvas.tsx, GenerateCard.tsx
│       ├── lib/           api.ts, supabase.ts
│       └── hooks/         useWorldStream.ts
├── backend/         FastAPI Python server (port 8024)
├── mobile/          Expo React Native iPhone app
├── .cursorrules     AI coding rules (READ FIRST)
└── package.json     Root — npm run dev starts both
```

## Version constraints (CRITICAL — do not change without testing)

| Package | Version | Why |
|---------|---------|-----|
| next | 15.1.7 | Clean. React 19 compatible. |
| react | ^19.0.0 | React 19 stable. Required by Next 15. |
| @sparkjsdev/spark | ^0.1.10 | WorldLabs Gaussian Splat renderer for .spz |
| three | ^0.183.0 | Used by SplatViewer (raw Three.js, not R3F) |

## 3D Splat Viewer (SplatViewer.tsx)
- Uses **raw Three.js + SparkJS** (no R3F) — mirrors official SparkJS quickstart
- `SparkRenderer` + `SplatMesh` + `SparkControls` — WASD + mouse look + scroll
- **Orientation fix**: `splatMesh.rotation.x = Math.PI` — WorldLabs exports Y-up but inverted; flip 180° around X
- Controls: click to lock pointer, WASD/arrows, scroll, Shift=faster, Ctrl=slower

## WorldViewer asset priority
1. **Splat** (splat_100k, splat_500k, splat_full) → SplatViewer (navigable)
2. **GLB** (mesh_glb) → model-viewer web component
3. **Thumbnail** → static img fallback

## Backend — list_worlds includes assets
`GET /worlds` returns `{ worlds: World[] }` with **assets** for each world. Required for SplatViewer to render — dashboard uses worlds from list, not separate getWorld(id) per selection.

## next.config.mjs — required webpack fixes
1. **asset/resource filename** — SparkJS WASM uses asset/inline; Next's default `filename` breaks it. Move `filename` to `asset/resource` only.
2. **url: false** — `config.module.parser.javascript.url = false` for SparkJS WASM loading.
3. **transpilePackages** — `["@react-three/fiber", "@react-three/drei", "three"]` if R3F used elsewhere.

## Key API contracts
- GET  /worlds          → { worlds: World[] } — **includes assets per world**
- POST /worlds          → World (creates async generation job)
- GET  /worlds/:id      → World + assets[]
- GET  /worlds/:id/stream → SSE stream of status updates (includes assets on complete)
- POST /upload/image    → { media_asset_id: string }
- GET  /health          → { worldlabs_key_set: boolean }

## WorldLabs API — critical facts
1. Request format uses `world_prompt` nesting.
2. Model names: `"Marble 0.1-mini"` / `"Marble 0.1-plus"` — capital M, space.
3. SPZ URLs: dict `{"100k": "...", "500k": "...", "full_res": "..."}` — NOT an array.
4. Auth header: `WLT-Api-Key: <key>`

## Design system
- **Palette**: Warm off-white (#F8F5F0 bg, #F3F0EA panels), Meta blue (#0082FB), cyan (#4DD9FF for badges).
- **Font**: DM Sans (Google Fonts via globals.css), system-ui fallback.
- **3D viewer**: Dark (#080D18) canvas. Badge text: #4DD9FF for "navigable splat" visibility.

## Python path
Use `/Users/julianng-thow-hing/miniconda3/bin/python3` for uvicorn; it's NOT on PATH in npm shell.
