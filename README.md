# WorldGen

**iPhone photo → ExecuTorch on-device processing → WorldLabs Marble → navigable 3D world**

A full-stack web dashboard for generating and exploring 3D worlds from iPhone photos using the WorldLabs API, with ExecuTorch-accelerated on-device preprocessing.

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  iPhone App (future)                                    │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Camera → ExecuTorch (depth + segmentation)     │   │
│  │  ↓                                              │   │
│  │  POST /upload/image → backend                   │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
          ↓
┌─────────────────────────────────────────────────────────┐
│  Backend  (FastAPI + SQLite)                            │
│  /health   /worlds   /upload                            │
│  ↕                                                      │
│  WorldLabs Marble API (async operation polling)         │
└─────────────────────────────────────────────────────────┘
          ↕
┌─────────────────────────────────────────────────────────┐
│  Frontend  (Next.js 14 + Three.js)                      │
│  172px world list │ 3D viewer │ 248px generation panel  │
└─────────────────────────────────────────────────────────┘
```

## What WorldLabs Returns

| Asset | Format | Notes |
|-------|--------|-------|
| Gaussian Splat (100k/500k/full) | `.spz` | Proprietary; convert to `.ply` for most renderers |
| Collider Mesh | `.glb` | Rendered directly in Three.js |
| Panorama | image | 360° background |
| Thumbnail | image | Preview in UI |

## What ExecuTorch Does (iPhone)

- **Depth estimation** — MiDaS or DepthAnything running via CoreML backend
- **Segmentation** — subject isolation before sending to WorldLabs
- **GPU acceleration** — via Apple Neural Engine through ExecuTorch's CoreML delegate

## Setup

### Backend
```bash
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # add your WORLDLABS_API_KEY
python run.py          # starts on :8024
```

### Frontend
```bash
cd frontend
pnpm install           # or npm install
pnpm dev               # starts on :3000
```

### API Key
Get a WorldLabs API key at [platform.worldlabs.ai](https://platform.worldlabs.ai).
Add it to `backend/.env`:
```
WORLDLABS_API_KEY=wlt_...
```

## Future: Ray-Ban Meta

The Meta Wearables Device Access Toolkit (announced Connect 2025, broader access 2026) will allow third-party apps to:
- Stream camera frames from Ray-Ban Meta glasses to an iPhone companion app
- Run ExecuTorch inference on each frame
- POST processed frames to `/upload/image` and trigger world generation in real-time

## Design System

Follows isaacgym's Notion/Cursor minimal aesthetic:
- Warm cream palette (`#fffffa`, `#f6f5ea`)
- Inline styles everywhere (no Tailwind in JSX)
- Inter font, 38px header, 172/flex/248 column layout
- Near-black primary buttons, ghost text buttons
- Forest green accent (`#3e5238`) for status indicators only
