"use client";

import { Suspense, useEffect, useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Download, Compass, Crosshair, Ruler, Aperture, X, Smartphone, Layers, Globe } from "lucide-react";

import { api, World } from "@/lib/api";
import { SplatViewer, ViewerMode, DofSettings } from "@/components/viewer/SplatViewer";
import { LiquidGlassBlob } from "@/components/viewer/LiquidGlassBlob";
import { ParticleCanvas } from "@/components/landing/ParticleCanvas";
import { useWorldStream } from "@/hooks/useWorldStream";
import { JourneyPanel } from "@/components/pipeline/JourneyPanel";
import { SplatOnboarding } from "@/components/viewer/SplatOnboarding";
import { fetchPipelineForWorld, fetchPipelineImageBlob } from "@/lib/supabase";
import type { GenerationJobRow } from "@/lib/supabase";
import { DepthGrid } from "@/components/viewer/DepthGrid";

// ── Design tokens ─────────────────────────────────────────────────────────────
const C = {
  bg:        "#06091A",
  text:      "#E8EDF8",
  textSub:   "rgba(232,237,248,0.55)",
  textMuted: "rgba(232,237,248,0.28)",
  cyan:      "#4DD9FF",
  blue:      "#0082FB",
  green:     "#34D399",
  border:    "rgba(255,255,255,0.10)",
} as const;

// Asset type → human-readable label
const ASSET_LABELS: Record<string, string> = {
  splat_100k:  "100K Splat",
  splat_500k:  "500K Splat",
  splat_full:  "Full Splat",
  mesh_glb:    "GLB Mesh",
  thumbnail:   "Thumbnail",
  video:       "Video",
};

function humanAssetLabel(type: string): string {
  return ASSET_LABELS[type] ?? type.replace(/_/g, " ");
}

const THINKING_PHRASES = [
  "Building your world…",
  "Processing scene…",
  "Generating splats…",
  "Almost there…",
  "Rendering depth…",
];

// Word cloud positions for processing overlay (relative to blob center 130,130 for 260px blob)
const WORD_SPOTS_DETAIL = [
  { x: -18, y: -12, size: 11 },
  { x: 150, y: -20, size: 12 },
  { x: -155, y: 8, size: 11 },
  { x: 12, y: 18, size: 10 },
  { x: 130, y: 60, size: 11 },
  { x: -120, y: -50, size: 10 },
];

/**
 * Auto-crop transparent PNG to content bounding box.
 * Falls back to original URL on CORS or any other error.
 */
async function autoCropTransparentPNG(imageUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    // Don't set crossOrigin — avoids CORS cache poisoning.
    // If getImageData throws (tainted canvas), falls back to original URL.
    img.onload = () => {
      try {
        const scale = Math.min(1, 512 / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) { resolve(imageUrl); return; }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        let minX = w, minY = h, maxX = 0, maxY = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 10) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX <= minX || maxY <= minY) { resolve(imageUrl); return; }
        const pad = Math.max(2, Math.round(Math.max(maxX - minX, maxY - minY) * 0.04));
        minX = Math.max(0, minX - pad);
        minY = Math.max(0, minY - pad);
        maxX = Math.min(w - 1, maxX + pad);
        maxY = Math.min(h - 1, maxY + pad);
        const cropW = maxX - minX + 1;
        const cropH = maxY - minY + 1;
        const cropped = document.createElement("canvas");
        cropped.width = cropW; cropped.height = cropH;
        const cCtx = cropped.getContext("2d");
        if (!cCtx) { resolve(imageUrl); return; }
        cCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
        cropped.toBlob(blob => {
          if (!blob) { resolve(imageUrl); return; }
          resolve(URL.createObjectURL(blob));
        }, "image/png");
      } catch { resolve(imageUrl); }
    };
    img.onerror = () => resolve(imageUrl);
    img.src = imageUrl;
  });
}

// ── Orbit element — handles image load errors gracefully ──────────────────────
function OrbitElement({ photoUrl, isCutout, cx, cy }: { photoUrl: string | null; isCutout?: boolean; cx: number; cy: number }) {
  const [imgFailed, setImgFailed] = useState(false);

  // Skip auto-crop for now — show image directly to isolate rendering issues
  const showPhoto = !!photoUrl && !imgFailed;
  console.log("[OrbitElement] RENDER — photoUrl:", photoUrl ? `${photoUrl.slice(0, 50)}...` : "null", "isCutout:", isCutout, "imgFailed:", imgFailed, "showPhoto:", showPhoto);

  return (
    <>
      {/* Orbit trail ring */}
      <div style={{
        position: "absolute",
        top: cy - 55, left: cx - 155,
        width: 310, height: 110,
        borderRadius: "50%",
        border: "1px solid rgba(77,217,255,0.08)",
        boxShadow: "0 0 30px rgba(0,130,251,0.06)",
        transform: "rotateX(68deg)",
        pointerEvents: "none", zIndex: 3,
        animation: "trailPulse 6s ease-in-out infinite",
      }} />
      {/* Glow trail */}
      <div style={{
        position: "absolute", top: cy, left: cx,
        width: 0, height: 0, zIndex: 4, pointerEvents: "none",
      }}>
        <div style={{ animation: "orbitX 6.5s ease-in-out infinite" }}>
          <div style={{ animation: "orbitY 6.5s ease-in-out infinite" }}>
            <div style={{
              width: 70, height: 70,
              marginLeft: -35, marginTop: -35,
              borderRadius: "50%",
              background: "radial-gradient(circle, rgba(0,200,255,0.25) 0%, transparent 70%)",
              filter: "blur(18px)",
            }} />
          </div>
        </div>
      </div>
      {/* Orbiting element */}
      <div style={{
        position: "absolute", top: cy, left: cx,
        width: 0, height: 0, zIndex: 5, pointerEvents: "none",
      }}>
        <div style={{ animation: "orbitX 6.5s ease-in-out infinite" }}>
          <div style={{ animation: "orbitY 6.5s ease-in-out infinite" }}>
            {showPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoUrl!}
                alt=""
                onError={() => { console.warn("[OrbitElement] img onError fired"); setImgFailed(true); }}
                onLoad={() => console.log("[OrbitElement] img loaded successfully")}
                style={isCutout ? {
                  width: 80, height: 80, objectFit: "contain",
                  marginLeft: -40, marginTop: -40,
                  filter: "drop-shadow(0 0 18px rgba(0,130,251,0.6)) drop-shadow(0 0 40px rgba(0,200,255,0.2))",
                } : {
                  width: 64, height: 64, objectFit: "cover",
                  marginLeft: -32, marginTop: -32,
                  borderRadius: 12,
                  border: "1.5px solid rgba(255,255,255,0.22)",
                  boxShadow: "0 0 36px rgba(0,130,251,0.5), 0 0 70px rgba(0,200,255,0.15)",
                }}
              />
            ) : (
              <div style={{
                width: 48, height: 48,
                marginLeft: -24, marginTop: -24,
                borderRadius: "50%",
                background: "linear-gradient(135deg, rgba(0,130,251,0.35) 0%, rgba(77,217,255,0.2) 50%, rgba(0,100,220,0.3) 100%)",
                border: "1.5px solid rgba(255,255,255,0.15)",
                boxShadow: "0 0 36px rgba(0,130,251,0.45), 0 0 70px rgba(0,200,255,0.12)",
                animation: "orbPulse 2.5s ease-in-out infinite",
              }} />
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function extractPromptWords(prompt: string | null | undefined): string[] {
  if (!prompt) return [];
  return prompt.split(/\s+/)
    .filter(w => w.length > 3)
    .map(w => w.replace(/[.,;:!?"'()[\]{}]/g, ""))
    .filter(w => w.length > 0);
}

function WorldPage() {
  const params       = useParams();
  const router       = useRouter();
  const searchParams = useSearchParams();
  const id           = Number(params.id);
  const queryClient  = useQueryClient();

  // Pipeline data passed from dashboard navigation (solves timing gap
  // where world_id isn't set on Supabase row during processing)
  const cutoutPathParam = searchParams.get("cutoutPath");
  const promptParam     = searchParams.get("prompt");
  const [phraseIdx,     setPhraseIdx]     = useState(0);
  const [viewerMode,    setViewerMode]    = useState<ViewerMode>("explore");
  const [dof,           setDof]           = useState<DofSettings>({ focalDistance: 4, aperture: 0 });
  const [dofOpen,       setDofOpen]       = useState(false);
  const [lastMeasure,   setLastMeasure]   = useState<number | null>(null);
  const [journeyOpen,   setJourneyOpen]   = useState(false);
  const [pipelineJob,   setPipelineJob]   = useState<GenerationJobRow | null>(null);
  const [isOnDevice,    setIsOnDevice]    = useState(false);

  const handleMeasure = useCallback((d: number) => setLastMeasure(d), []);

  const { data: worldsData } = useQuery({
    queryKey: ["worlds"],
    queryFn: api.listWorlds,
    refetchInterval: 8000,
  });

  const worlds = worldsData?.worlds ?? [];
  const world: World | undefined = worlds.find(w => w.id === id);

  const isProcessing = world?.status === "processing" || world?.status === "pending";
  const isComplete   = world?.status === "complete";
  const isFailed     = world?.status === "failed";

  useWorldStream(world?.id ?? null, world?.status);

  const splatAsset = world?.assets?.find(a =>
    a.asset_type === "splat_500k" || a.asset_type === "splat_full" || a.asset_type === "splat_100k"
  );
  const glbAsset  = world?.assets?.find(a => a.asset_type === "mesh_glb");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  void glbAsset; // reserved for future GLB rendering

  const [pipelineBlobUrl, setPipelineBlobUrl] = useState<string | null>(null);

  // Fetch pipeline cutout image from URL param (passed by dashboard) or Supabase query
  useEffect(() => {
    // 1. Try URL param first (available immediately, solves timing gap)
    if (cutoutPathParam) {
      console.log("[WorldPage] Fetching signed URL from cutoutPath param:", cutoutPathParam);
      fetchPipelineImageBlob(cutoutPathParam).then(url => {
        console.log("[WorldPage] Cutout signed URL result:", url ? `${url.slice(0, 80)}...` : "null");
        if (url) setPipelineBlobUrl(url);
      });
    }

    // 2. Also try Supabase query (works after finalizePipelineJob sets world_id)
    if (!id) return;
    fetchPipelineForWorld(id).then(j => {
      console.log("[WorldPage] fetchPipelineForWorld result:", j ? `job ${j.id}, cutout=${j.cutout_image_path}` : "null");
      setPipelineJob(j);
      setIsOnDevice(!!j);
      if (j?.cutout_image_path && !cutoutPathParam) {
        fetchPipelineImageBlob(j.cutout_image_path).then(url => {
          console.log("[WorldPage] Cutout signed URL from pipeline job:", url ? `${url.slice(0, 80)}...` : "null");
          if (url) setPipelineBlobUrl(url);
        });
      }
    });
  }, [id, cutoutPathParam]);

  // Resolve orbit image: regular photo (demo) vs transparent cutout (mobile pipeline)
  const orbitPhotoUrl = world?.input_url || pipelineBlobUrl || null;
  const orbitIsCutout = !world?.input_url && !!pipelineBlobUrl;
  const orbitPrompt = world?.prompt ?? promptParam ?? pipelineJob?.pipeline?.prompt;
  console.log("[WorldPage] RENDER — status:", world?.status, "isProcessing:", isProcessing, "orbitPhotoUrl:", orbitPhotoUrl ? `${orbitPhotoUrl.slice(0, 50)}...` : "null", "pipelineBlobUrl:", pipelineBlobUrl ? "SET" : "null", "cutoutPathParam:", cutoutPathParam);

  // Splat quality label
  const splatQuality = splatAsset?.asset_type === "splat_full" ? "Full" :
    splatAsset?.asset_type === "splat_500k" ? "500K" :
    splatAsset?.asset_type === "splat_100k" ? "100K" : null;

  // Rotate thinking phrases
  useEffect(() => {
    if (!isProcessing) return;
    const timer = setInterval(() => setPhraseIdx(i => (i + 1) % THINKING_PHRASES.length), 2800);
    return () => clearInterval(timer);
  }, [isProcessing]);

  // Fetch the full world (with assets) if not already in cache
  useEffect(() => {
    if (id && !world) {
      api.getWorld(id).then(w => {
        queryClient.setQueryData(["worlds"], (old: { worlds: World[] } | undefined) => {
          if (!old) return { worlds: [w] };
          const exists = old.worlds.find(x => x.id === w.id);
          return { worlds: exists ? old.worlds.map(x => x.id === w.id ? w : x) : [w, ...old.worlds] };
        });
      }).catch(() => {});
    }
  }, [id, world, queryClient]);

  return (
    <div style={{
      width: "100vw", height: "100vh",
      background: C.bg,
      color: C.text,
      fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif',
      position: "relative", overflow: "hidden",
    }}>

      {/* ── Journey Panel (slide-out pipeline drawer) ── */}
      {world && (
        <JourneyPanel
          worldId={id}
          worldName={world.name}
          open={journeyOpen}
          onClose={() => setJourneyOpen(false)}
        />
      )}

      {/* ── Splat viewer (full screen) ── */}
      {isComplete && splatAsset && (
        <>
          <SplatViewer
            url={splatAsset.url}
            mode={viewerMode}
            dof={dof}
            onMeasure={handleMeasure}
          />
          <SplatOnboarding />
        </>
      )}

      {/* ── GLB fallback ── */}
      {isComplete && !splatAsset && glbAsset && (
        <div style={{ position: "absolute", inset: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {world?.thumbnail_url && (
            <img src={world.thumbnail_url} alt={world.name}
              style={{ width: "100%", height: "100%", objectFit: "cover", opacity: 0.85 }} />
          )}
        </div>
      )}

      {/* ── Thumbnail fallback ── */}
      {isComplete && !splatAsset && !glbAsset && world?.thumbnail_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={world.thumbnail_url}
          alt={world.name}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
      )}

      {/* ── Processing state — blob + orbit + word cloud + depth grid ── */}
      {isProcessing && (
        <div style={{
          position: "absolute", inset: 0,
          background: "radial-gradient(ellipse 70% 60% at 50% 50%, rgba(0,60,160,0.15) 0%, transparent 70%)",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: 0,
        }}>
          <DepthGrid active opacity={0.6} />
          <div style={{ position: "relative", overflow: "visible" }}>
            {/* Glow rings */}
            <div style={{
              position: "absolute", inset: -60, borderRadius: "50%",
              background: "radial-gradient(circle at 32% 38%, rgba(0,130,251,0.45), rgba(0,200,255,0.3), transparent 65%)",
              filter: "blur(48px)",
              animation: "glowRing1 4s ease-in-out infinite",
            }} />
            <div style={{
              position: "absolute", inset: -60, borderRadius: "50%",
              background: "radial-gradient(circle at 68% 62%, rgba(0,200,255,0.3), rgba(0,100,220,0.2), transparent 65%)",
              filter: "blur(60px)",
              animation: "glowRing2 5s ease-in-out infinite 0.6s",
            }} />

            {/* 3D orbiting element — always visible */}
            <OrbitElement photoUrl={orbitPhotoUrl} isCutout={orbitIsCutout} cx={130} cy={130} />

            {/* Prompt word cloud */}
            {(() => {
              const words = extractPromptWords(orbitPrompt);
              if (words.length === 0) return null;
              return WORD_SPOTS_DETAIL.map((spot, i) => {
                const word = words[i % words.length];
                if (!word) return null;
                const isInside = Math.abs(spot.x) < 50 && Math.abs(spot.y) < 50;
                return (
                  <span key={i} style={{
                    position: "absolute",
                    left: 130 + spot.x, top: 130 + spot.y,
                    fontSize: spot.size,
                    color: isInside ? "rgba(150,210,255,0.22)" : "rgba(100,180,255,0.3)",
                    fontStyle: "italic", fontWeight: 300,
                    pointerEvents: "none", whiteSpace: "nowrap",
                    animation: "wordDrift 6s ease-in-out infinite",
                    animationDelay: `${i * 0.7}s`,
                    zIndex: isInside ? 1 : 3,
                    textShadow: isInside ? "none" : "0 0 16px rgba(0,130,251,0.25)",
                  }}>
                    {word}
                  </span>
                );
              });
            })()}

            {/* z-index:2 keeps the blob below the orbit element (z-index 3/4/5) */}
            <div style={{ position: "relative", zIndex: 2 }}>
              <LiquidGlassBlob isAnimating brightEnv size={260} />
            </div>
          </div>
          <div style={{ marginTop: -6, textAlign: "center" }}>
            <span className="world-grad-thinking">
              {THINKING_PHRASES[phraseIdx]}
            </span>

            {/* Prompt quote */}
            {orbitPrompt && (
              <div style={{
                fontSize: 12, fontStyle: "italic",
                color: "rgba(200,220,255,0.55)",
                marginTop: 8, maxWidth: 420,
                animation: "promptFade 3s ease-in-out infinite",
                lineHeight: 1.5,
              }}>
                &ldquo;{orbitPrompt}&rdquo;
              </div>
            )}

            {world?.error && (
              <div style={{ fontSize: 11, color: "rgba(0,200,255,0.6)", marginTop: 5 }}>
                {world.error}
              </div>
            )}
            <div style={{ fontSize: 11, color: "rgba(232,237,248,0.3)", marginTop: 4 }}>
              {world?.model_version ?? "Marble"}
            </div>
          </div>
        </div>
      )}

      {/* ── Failed state ── */}
      {isFailed && (
        <div style={{
          position: "absolute", inset: 0,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: 12,
        }}>
          <div style={{
            width: 48, height: 48, borderRadius: "50%",
            background: "rgba(248,113,113,0.08)",
            border: "1px solid rgba(248,113,113,0.15)",
            display: "flex", alignItems: "center", justifyContent: "center",
            marginBottom: 4,
          }}>
            <X style={{ width: 20, height: 20, color: "#F87171" }} />
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, color: "#F87171" }}>Generation failed</div>
          {world?.error && (
            <div style={{
              fontSize: 11, color: "rgba(248,113,113,0.6)",
              maxWidth: 360, textAlign: "center", lineHeight: 1.5,
            }}>
              {world.error}
            </div>
          )}
          <button
            onClick={() => router.push("/dashboard")}
            style={{
              marginTop: 8, padding: "8px 22px", borderRadius: 8,
              background: "rgba(255,255,255,0.06)",
              border: `1px solid ${C.border}`,
              color: C.text, fontSize: 12, cursor: "pointer",
              fontFamily: "inherit", fontWeight: 500,
              transition: "background 0.14s",
            }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.12)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.06)"}
          >
            Back to Dashboard
          </button>
        </div>
      )}

      {/* ── Top bar overlay ── */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0,
        background: "linear-gradient(to bottom, rgba(6,9,26,0.78) 0%, rgba(6,9,26,0.3) 70%, transparent 100%)",
        padding: "12px 16px 24px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        zIndex: 30,
      }}>
        {/* Left: back + journey */}
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <button
            onClick={() => router.push("/dashboard")}
            style={{
              display: "flex", alignItems: "center", gap: 6,
              padding: "6px 12px", borderRadius: 8,
              background: "rgba(255,255,255,0.08)",
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
              border: `1px solid ${C.border}`,
              color: C.text, fontSize: 12, fontFamily: "inherit",
              cursor: "pointer", fontWeight: 500,
              transition: "background 0.14s",
              letterSpacing: "-0.01em",
            }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.14)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.08)"}
          >
            <ArrowLeft style={{ width: 12, height: 12 }} />
            Dashboard
          </button>

          {/* Journey panel toggle */}
          {isOnDevice && isComplete && (
            <button
              onClick={() => setJourneyOpen(v => !v)}
              title="View on-device pipeline journey"
              style={{
                display: "flex", alignItems: "center", gap: 5,
                padding: "6px 11px", borderRadius: 8,
                background: journeyOpen ? "rgba(0,130,251,0.22)" : "rgba(255,255,255,0.08)",
                backdropFilter: "blur(16px)",
                WebkitBackdropFilter: "blur(16px)",
                border: `1px solid ${journeyOpen ? "rgba(0,130,251,0.35)" : C.border}`,
                color: journeyOpen ? C.cyan : C.textSub,
                fontSize: 11, fontFamily: "inherit", fontWeight: 600,
                cursor: "pointer",
                transition: "all 0.14s",
              }}
            >
              <Smartphone style={{ width: 11, height: 11 }} />
              Pipeline
            </button>
          )}
        </div>

        {/* Center: world name + badges */}
        <div style={{
          position: "absolute", left: "50%", transform: "translateX(-50%)",
          display: "flex", alignItems: "center", gap: 7,
        }}>
          {world && (
            <span style={{
              fontSize: 13, fontWeight: 500,
              color: "rgba(232,237,248,0.75)",
              letterSpacing: "-0.015em",
            }}>
              {world.name}
            </span>
          )}
          {/* On-device badge */}
          {isOnDevice && (
            <div style={{
              display: "flex", alignItems: "center", gap: 4,
              padding: "2px 8px", borderRadius: 5,
              background: "rgba(77,217,255,0.08)",
              border: "1px solid rgba(77,217,255,0.15)",
            }}>
              <div style={{
                width: 4, height: 4, borderRadius: "50%",
                background: C.cyan,
                boxShadow: "0 0 6px rgba(77,217,255,0.5)",
              }} />
              <span style={{
                fontSize: 8, fontWeight: 700, color: C.cyan,
                letterSpacing: "0.05em",
              }}>
                ON-DEVICE
              </span>
            </div>
          )}
          {/* Quality badge */}
          {isComplete && splatQuality && (
            <div style={{
              display: "flex", alignItems: "center", gap: 3,
              padding: "2px 7px", borderRadius: 5,
              background: "rgba(52,211,153,0.08)",
              border: "1px solid rgba(52,211,153,0.15)",
            }}>
              <Layers style={{ width: 8, height: 8, color: C.green }} />
              <span style={{
                fontSize: 8, fontWeight: 700, color: C.green,
                letterSpacing: "0.04em",
              }}>
                {splatQuality}
              </span>
            </div>
          )}
        </div>

        {/* Right: new world */}
        <button
          onClick={() => router.push("/dashboard")}
          style={{
            padding: "6px 14px", borderRadius: 8,
            background: "linear-gradient(135deg, #0082FB 0%, #00C8FF 100%)",
            border: "none", color: "#fff",
            fontSize: 12, fontFamily: "inherit", fontWeight: 600,
            cursor: "pointer", letterSpacing: "-0.01em",
            boxShadow: "0 2px 12px rgba(0,130,251,0.3)",
            transition: "box-shadow 0.14s",
          }}
        >
          + New World
        </button>
      </div>

      {/* ── Viewer toolbar (mode + DOF) — WorldLabs glass-pill style ── */}
      {isComplete && splatAsset && (
        <div style={{
          position: "absolute", bottom: 68, left: "50%",
          transform: "translateX(-50%)",
          display: "flex", alignItems: "center", gap: 3,
          padding: "4px 5px",
          borderRadius: 12,
          background: "rgba(6,9,26,0.72)",
          backdropFilter: "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
          border: `1px solid ${C.border}`,
          boxShadow: "0 4px 24px rgba(0,0,0,0.4)",
          zIndex: 35,
        }}>
          {([
            { id: "explore" as ViewerMode,  Icon: Compass,    title: "Explore (WASD)" },
            { id: "teleport" as ViewerMode, Icon: Crosshair,  title: "Teleport (click to move)" },
            { id: "measure"  as ViewerMode, Icon: Ruler,      title: "Measure (two-click distance)" },
          ] as { id: ViewerMode; Icon: React.FC<{ style?: React.CSSProperties }>; title: string }[]).map(({ id, Icon, title }) => (
            <button
              key={id}
              onClick={() => { setViewerMode(id); if (id !== "measure") setLastMeasure(null); }}
              title={title}
              style={{
                width: 32, height: 32, borderRadius: 8,
                background: viewerMode === id ? "rgba(0,130,251,0.25)" : "transparent",
                border: "none",
                color: viewerMode === id ? C.cyan : C.textMuted,
                cursor: "pointer",
                display: "flex", alignItems: "center", justifyContent: "center",
                transition: "all 0.14s",
              }}
            >
              <Icon style={{ width: 14, height: 14 }} />
            </button>
          ))}

          <div style={{ width: 1, height: 18, background: "rgba(255,255,255,0.08)", margin: "0 2px" }} />

          <button
            onClick={() => setDofOpen(v => !v)}
            title="Depth of Field"
            style={{
              width: 32, height: 32, borderRadius: 8,
              background: dofOpen || dof.aperture > 0 ? "rgba(0,130,251,0.25)" : "transparent",
              border: "none",
              color: dofOpen || dof.aperture > 0 ? C.cyan : C.textMuted,
              cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
              transition: "all 0.14s",
            }}
          >
            <Aperture style={{ width: 14, height: 14 }} />
          </button>
        </div>
      )}

      {/* ── DOF glass-pill panel ── */}
      {isComplete && splatAsset && dofOpen && (
        <div style={{
          position: "absolute", bottom: 112, right: 16,
          background: "rgba(6,9,26,0.88)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          border: `1px solid ${C.border}`,
          borderRadius: 14, padding: "14px 16px",
          zIndex: 40, minWidth: 220,
          boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
          fontFamily: '"DM Sans", system-ui, sans-serif',
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span style={{
              fontSize: 9, fontWeight: 700, color: C.textMuted,
              letterSpacing: "0.06em", textTransform: "uppercase",
            }}>
              Depth of Field
            </span>
            <button
              onClick={() => { setDof(d => ({ ...d, aperture: 0 })); setDofOpen(false); }}
              style={{ background: "none", border: "none", cursor: "pointer", color: C.textMuted, padding: 2 }}
            >
              <X style={{ width: 11, height: 11 }} />
            </button>
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
              <span style={{ fontSize: 10, color: C.textSub }}>Focus distance</span>
              <span style={{ fontSize: 10, color: C.cyan, fontVariantNumeric: "tabular-nums" }}>{dof.focalDistance.toFixed(1)} m</span>
            </div>
            <input
              type="range" min={0.5} max={20} step={0.1}
              value={dof.focalDistance}
              onChange={e => setDof(d => ({ ...d, focalDistance: Number(e.target.value) }))}
              style={{ width: "100%", accentColor: C.blue }}
            />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
              <span style={{ fontSize: 10, color: C.textSub }}>Aperture</span>
              <span style={{ fontSize: 10, color: C.cyan, fontVariantNumeric: "tabular-nums" }}>
                {dof.aperture === 0 ? "Off" : dof.aperture.toFixed(3)}
              </span>
            </div>
            <input
              type="range" min={0} max={0.03} step={0.001}
              value={dof.aperture}
              onChange={e => setDof(d => ({ ...d, aperture: Number(e.target.value) }))}
              style={{ width: "100%", accentColor: C.blue }}
            />
          </div>
        </div>
      )}

      {/* ── Bottom info bar ── */}
      {isComplete && (
        <div style={{
          position: "absolute", bottom: 0, left: 0, right: 0,
          background: "linear-gradient(to top, rgba(6,9,26,0.82) 0%, rgba(6,9,26,0.4) 60%, transparent 100%)",
          padding: "32px 20px 14px",
          zIndex: 30,
        }}>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
          }}>
            {/* Left: world meta */}
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {world?.thumbnail_url && (
                <div style={{
                  width: 32, height: 32, borderRadius: 8,
                  overflow: "hidden",
                  border: `1px solid ${C.border}`,
                  flexShrink: 0,
                }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={world.thumbnail_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                </div>
              )}
              <div>
                <div style={{
                  fontSize: 12, fontWeight: 600, color: C.text,
                  letterSpacing: "-0.01em",
                }}>
                  {world?.name}
                </div>
                <div style={{
                  fontSize: 10, color: C.textMuted,
                  display: "flex", alignItems: "center", gap: 6,
                  marginTop: 1,
                }}>
                  <Globe style={{ width: 9, height: 9 }} />
                  {world?.model_version}
                  {splatAsset && (
                    <span style={{ color: C.cyan }}>
                      · Navigable {splatQuality ? splatQuality + " " : ""}Splat
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: asset downloads */}
            <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
              {world?.assets?.map(a => (
                <a
                  key={a.id}
                  href={a.url.startsWith("https://") ? a.url : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Download ${humanAssetLabel(a.asset_type)}`}
                  style={{
                    display: "flex", alignItems: "center", gap: 4,
                    fontSize: 10, color: "rgba(160,200,255,0.8)",
                    background: "rgba(255,255,255,0.06)",
                    backdropFilter: "blur(12px)",
                    WebkitBackdropFilter: "blur(12px)",
                    border: `1px solid ${C.border}`,
                    borderRadius: 7, padding: "5px 10px",
                    textDecoration: "none", fontWeight: 500,
                    transition: "background 0.14s, border-color 0.14s",
                    letterSpacing: "-0.01em",
                  }}
                >
                  <Download style={{ width: 9, height: 9, opacity: 0.7 }} />
                  {humanAssetLabel(a.asset_type)}
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes glowRing1 {
          0%, 100% { transform: scale(1) rotate(0deg); opacity: 0.5; }
          50% { transform: scale(1.35) rotate(180deg); opacity: 0.85; }
        }
        @keyframes glowRing2 {
          0%, 100% { transform: scale(1.1) rotate(360deg); opacity: 0.35; }
          50% { transform: scale(1.45) rotate(180deg); opacity: 0.65; }
        }
        @keyframes textPulse {
          0%, 100% { opacity: 0.6; }
          50% { opacity: 1; }
        }
        .world-grad-thinking {
          display: block;
          font-size: 15px; font-weight: 600; letter-spacing: -0.01em;
          background: linear-gradient(90deg, #4DD9FF 0%, #fff 50%, #0082FB 100%);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
          background-clip: text;
          animation: textPulse 2.5s ease-in-out infinite;
        }
        /* 3D elliptical orbit */
        @keyframes orbitX {
          0%   { transform: translateX(155px); }
          25%  { transform: translateX(0px); }
          50%  { transform: translateX(-155px); }
          75%  { transform: translateX(0px); }
          100% { transform: translateX(155px); }
        }
        @keyframes orbitY {
          0%   { transform: translateY(0px) scale(1) rotate(0deg); }
          25%  { transform: translateY(-48px) scale(0.65) rotate(-4deg); }
          50%  { transform: translateY(0px) scale(1) rotate(0deg); }
          75%  { transform: translateY(48px) scale(1.22) rotate(4deg); }
          100% { transform: translateY(0px) scale(1) rotate(0deg); }
        }
        @keyframes trailPulse {
          0%, 100% { opacity: 0.4; transform: rotateX(68deg) scale(1); }
          50%      { opacity: 0.8; transform: rotateX(68deg) scale(1.04); }
        }
        @keyframes orbPulse {
          0%, 100% { transform: scale(1); }
          50%      { transform: scale(1.08); }
        }
        @keyframes wordDrift {
          0%, 100% { opacity: 0; transform: translateY(6px); }
          20%, 80% { opacity: 1; transform: translateY(0); }
        }
        @keyframes promptFade {
          0%, 100% { opacity: 0.4; }
          50%      { opacity: 0.75; }
        }
      `}</style>
    </div>
  );
}

export default function WorldPageWrapper() {
  return (
    <Suspense fallback={
      <div style={{
        height: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        background: "#06091A",
      }}>
        <Loader2 className="animate-spin" style={{ width: 24, height: 24, color: "#0082FB" }} />
      </div>
    }>
      <WorldPage />
    </Suspense>
  );
}
