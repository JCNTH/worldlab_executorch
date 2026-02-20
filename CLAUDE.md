# WorldGen — Claude Project Context

## Stack
- **Frontend**: Next.js 14.2.0, React 18.2.0, TypeScript, @react-three/fiber v8, @sparkjsdev/spark
- **Backend**: FastAPI, SQLite/SQLModel
- **3D**: SparkJS (.spz Gaussian Splats), R3F + Three.js

## Version constraints (do not change)
- `next`: 14.2.0 — 14.2.16+ uses React.use (React 19 only); Next 15 + R3F v8 = ReactCurrentOwner
- `react` / `react-dom`: 18.2.0 exact
- `@react-three/fiber`: ^8.15.0 (v8 only)
- `@react-three/drei`: ^9.96.0

## next.config.mjs requirements
1. Webpack alias (client only): `react` and `react-dom` → project `node_modules` when `!isServer` (R3F singleton; server alias breaks useContext)
2. Move `module.generator['asset'].filename` to `asset/resource` only (SparkJS WASM fix)
3. `transpilePackages`: ["@react-three/fiber", "@react-three/drei", "three"]

## Layout
- No `next/font` — use system fonts to avoid preload issues
- Font: `Inter, system-ui, sans-serif`

## Design
- Warm off-white (#F8F5F0), Meta blue gradient accents
- Inline styles only, `const C = {...}` per component
- See `.cursorrules` for full rules

## Run
```bash
npm run dev   # predev kills 3000, 8024; starts backend + frontend
```

## Key paths
- `frontend/src/app/page.tsx` — main page
- `frontend/src/components/viewer/WorldViewer.tsx` — 3D canvas
- `frontend/next.config.mjs` — webpack fixes
- `backend/main.py` — FastAPI app
