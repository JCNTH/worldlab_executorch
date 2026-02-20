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
├── frontend/        Next.js 14 web app (port 3000)
│   └── src/
│       ├── app/           globals.css, layout.tsx, page.tsx
│       ├── components/
│       │   ├── viewer/    WorldViewer.tsx  (SparkJS + R3F + GLSL)
│       │   ├── panels/    WorldList.tsx, GenerationPanel.tsx
│       │   └── effects/   AuroraBackground.tsx (gutted — returns null)
│       ├── lib/           api.ts
│       └── providers/     Providers.tsx
├── backend/         FastAPI Python server (port 8024)
├── mobile/          Expo React Native iPhone app
├── .cursorrules     AI coding rules (READ FIRST)
└── package.json     Root — npm run dev starts both
```

## Version constraints (CRITICAL — do not change without testing)

| Package | Version | Why |
|---------|---------|-----|
| next | 15.1.7 | Clean. React 19 compatible. No webpack hacks needed. |
| react | ^19.0.0 | React 19 stable. Required by Next 15. |
| react-dom | ^19.0.0 | Must match react. |
| @tanstack/react-query | ^5.20.0 | Works with React 19. |
| lucide-react | ^0.330.0 | Icon set. |

**No Three.js / R3F / SparkJS in this stack.** WorldViewer is a CSS canvas viewer.
The 3D splat rendering will be re-added once WorldLabs API is connected and working.

**Confirmed working**: Next 15 + React 19 — clean compile, no webpack tricks.

## next.config.mjs — required webpack fixes

1. **React singleton alias (client only)** — R3F v8 accesses `React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentOwner`. If webpack resolves a second React copy on the client, it crashes. Alias forces single instance. Must apply only when `!isServer` — server alias breaks Next.js internal React context (useContext null).

2. **asset/inline generator** — Next sets `module.generator['asset'].filename`; webpack propagates to asset/inline where it's invalid. @sparkjsdev/spark embeds WASM via `new URL("data:...", import.meta.url)` → asset/inline. Fix: move `filename` to `asset/resource` only.

3. **transpilePackages** — `["@react-three/fiber", "@react-three/drei", "three"]` so Next handles their ESM correctly.

## Layout / fonts
- **No next/font** — use system fonts (`Inter, system-ui, sans-serif`) to avoid `react-dom.preload` issues with older Next/React combos.
- Layout: `src/app/layout.tsx` — no font import, inline body style.

## Key API contracts (verified against WorldLabs docs)
- GET  /worlds          → { worlds: World[] }
- POST /worlds          → World (creates async generation job)
- GET  /worlds/:id      → World + assets[]
- GET  /worlds/:id/stream → SSE stream of status updates
- POST /upload/image    → { media_asset_id: string }   ← UUID, NOT a URL
- GET  /health          → { worldlabs_key_set: boolean }

## WorldLabs API — critical facts
1. Request format uses `world_prompt` nesting.
2. Model names: `"Marble 0.1-mini"` / `"Marble 0.1-plus"` — capital M, space.
3. Upload returns `media_asset_id` (UUID), not a URL.
4. SPZ URLs: dict `{"100k": "...", "500k": "...", "full_res": "..."}` — NOT an array.
5. Auth header: `WLT-Api-Key: <key>`

## Design system (current)
- **Palette**: Warm off-white (#F8F5F0 bg, #F3F0EA panels), Meta blue gradient (#0082FB → #00C8FF) for accents.
- **Font**: Inter / system-ui (no next/font).
- **Layout**: 172px left | flex main | 248px right. Header 42px.
- **Styles**: Inline only, `const C = {...}` in components. No Tailwind in JSX.
- **3D viewer**: Dark (#111) canvas. SparkJS SplatMesh for .spz. GLSL particles + aurora plane for empty state.

## Python path
Use `/Users/julianng-thow-hing/miniconda3/bin/python3` for uvicorn; it's NOT on PATH in npm shell.
