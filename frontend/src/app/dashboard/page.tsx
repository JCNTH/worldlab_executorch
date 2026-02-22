"use client";

import { Suspense, useState, useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, Upload, ChevronRight } from "lucide-react";

import { api, World } from "@/lib/api";
import { LiquidGlassBlob } from "@/components/viewer/LiquidGlassBlob";
import { PipelineCard } from "@/components/viewer/PipelineCard";
import { ParticleCanvas } from "@/components/landing/ParticleCanvas";
import { DepthGrid } from "@/components/viewer/DepthGrid";
import { useWorldStream } from "@/hooks/useWorldStream";
import { subscribeToPipelineUpdates, fetchPipelineImageBlob, fetchAllPipelineJobs, GenerationJobRow } from "@/lib/supabase";

// ── Design tokens ─────────────────────────────────────────────────────────────
const C = {
  bg:          "#06091A",
  sidebar:     "rgba(255,255,255,0.03)",
  sidebarBord: "rgba(255,255,255,0.07)",
  text:        "#E8EDF8",
  textSub:     "rgba(232,237,248,0.55)",
  textMuted:   "rgba(232,237,248,0.28)",
  blue:        "#0082FB",
  cyan:        "#4DD9FF",
  gradBtn:     "linear-gradient(135deg, #0082FB 0%, #00C8FF 100%)",
  border:      "rgba(255,255,255,0.08)",
  inputBg:     "rgba(255,255,255,0.06)",
  inputBord:   "rgba(255,255,255,0.12)",
  successText: "#34D399",
  errorText:   "#F87171",
} as const;

const DEMO_SCENES = [
  { label: "Forest",    uri: "https://images.unsplash.com/photo-1448375240586-882707db888b?w=1280&q=80" },
  { label: "Mountains", uri: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1280&q=80" },
  { label: "Ruins",     uri: "https://images.unsplash.com/photo-1555993539-1732b0258235?w=1280&q=80" },
  { label: "Beach",     uri: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1280&q=80" },
] as const;

const THINKING_PHRASES = [
  "Building your world…",
  "Processing scene…",
  "Generating splats…",
  "Almost there…",
  "Rendering depth…",
];

// ── Word cloud positions (relative to blob center) ────────────────────────────
const WORD_SPOTS = [
  { x: -20, y: -15, size: 11 },    // inside blob, upper-left
  { x: 160, y: -25, size: 12 },    // outside, right
  { x: -165, y: 10, size: 11 },    // outside, left
  { x: 15, y: 20, size: 10 },      // inside blob, center-right
  { x: 135, y: 65, size: 11 },     // outside, bottom-right
  { x: -130, y: -55, size: 10 },   // outside, upper-left
  { x: 35, y: -40, size: 10 },     // inside blob, upper
  { x: -55, y: 45, size: 11 },     // inside blob, lower-left
];

// ── Orbit element — handles image load errors gracefully ──────────────────────
function DashOrbitElement({ photoUrl, isCutout, cx, cy }: { photoUrl: string | null; isCutout?: boolean; cx: number; cy: number }) {
  const [imgFailed, setImgFailed] = useState(false);
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);

  // Auto-crop transparent PNGs to content bounding box
  useEffect(() => {
    if (!photoUrl) { setDisplayUrl(null); return; }
    if (isCutout) {
      autoCropTransparentPNG(photoUrl).then(setDisplayUrl);
    } else {
      setDisplayUrl(photoUrl);
    }
  }, [photoUrl, isCutout]);

  const showPhoto = !!displayUrl && !imgFailed;

  return (
    <>
      {/* Orbit trail — ghostly elliptical ring */}
      <div style={{
        position: "absolute",
        top: cy - 55, left: cx - 155,
        width: 310, height: 110,
        borderRadius: "50%",
        border: "1px solid rgba(77,217,255,0.06)",
        boxShadow: "0 0 20px rgba(0,130,251,0.04)",
        transform: "rotateX(68deg)",
        pointerEvents: "none", zIndex: 3,
        animation: "trailPulse 6s ease-in-out infinite",
      }} />
      {/* Glow trail */}
      <div style={{
        position: "absolute", top: cy, left: cx,
        width: 0, height: 0, zIndex: 5, pointerEvents: "none",
      }}>
        <div style={{ animation: "orbitX 6.5s ease-in-out infinite" }}>
          <div style={{ animation: "orbitY 6.5s ease-in-out infinite" }}>
            <div style={{
              width: 80, height: 80,
              marginLeft: -40, marginTop: -40,
              borderRadius: "50%",
              background: "radial-gradient(circle, rgba(0,200,255,0.25) 0%, transparent 70%)",
              filter: "blur(20px)",
              animation: "trailGlow 6.5s ease-in-out infinite",
            }} />
          </div>
        </div>
      </div>
      {/* Orbiting element */}
      <div style={{
        position: "absolute", top: cy, left: cx,
        width: 0, height: 0, zIndex: 6, pointerEvents: "none",
      }}>
        <div style={{ animation: "orbitX 6.5s ease-in-out infinite" }}>
          <div style={{ animation: "orbitY 6.5s ease-in-out infinite" }}>
            {showPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={displayUrl!}
                alt=""
                onError={() => setImgFailed(true)}
                style={isCutout ? {
                  width: 84, height: 84, objectFit: "contain",
                  marginLeft: -42, marginTop: -42,
                  filter: "drop-shadow(0 0 18px rgba(0,130,251,0.6)) drop-shadow(0 0 40px rgba(0,200,255,0.2))",
                } : {
                  width: 72, height: 72, objectFit: "cover",
                  marginLeft: -36, marginTop: -36,
                  borderRadius: 14,
                  border: "1.5px solid rgba(255,255,255,0.22)",
                  boxShadow: "0 0 40px rgba(0,130,251,0.5), 0 0 80px rgba(0,200,255,0.15), 0 8px 32px rgba(0,0,0,0.4)",
                }}
              />
            ) : (
              /* Frosted glass orb placeholder */
              <div style={{
                width: 56, height: 56,
                marginLeft: -28, marginTop: -28,
                borderRadius: "50%",
                background: "linear-gradient(135deg, rgba(0,130,251,0.4) 0%, rgba(77,217,255,0.25) 50%, rgba(0,100,220,0.35) 100%)",
                border: "1.5px solid rgba(255,255,255,0.18)",
                boxShadow: "0 0 40px rgba(0,130,251,0.5), 0 0 80px rgba(0,200,255,0.15), inset 0 0 20px rgba(255,255,255,0.1)",
                animation: "orbPulse 2.5s ease-in-out infinite",
              }}>
                {/* Inner specular highlight */}
                <div style={{
                  position: "absolute", top: 8, left: 10,
                  width: 18, height: 12, borderRadius: "50%",
                  background: "radial-gradient(ellipse, rgba(255,255,255,0.3) 0%, transparent 100%)",
                  transform: "rotate(-20deg)",
                }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Auto-crop transparent PNG to content bounding box.
 * Loads image onto a downscaled canvas, finds opaque pixel bounds,
 * crops, and returns a blob URL. Falls back to original on any error.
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

function extractPromptWords(prompt: string | null | undefined): string[] {
  if (!prompt) return [];
  return prompt.split(/\s+/)
    .filter(w => w.length > 3)
    .map(w => w.replace(/[.,;:!?"'()[\]{}]/g, ""))
    .filter(w => w.length > 0);
}

function timeAgo(dateStr: string): string {
  const s = Math.floor((Date.now() - new Date(dateStr + "Z").getTime()) / 1000);
  if (s < 60)    return "just now";
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// ── Sidebar world thumbnail ────────────────────────────────────────────────────
function WorldThumb({ world, onClick, onDelete, isOnDevice }: { world: World; onClick: () => void; onDelete: () => void; isOnDevice?: boolean }) {
  const isProcessing = world.status === "processing" || world.status === "pending";
  const [hovered, setHovered] = useState(false);

  return (
    <div
      style={{ position: "relative" }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        onClick={onClick}
        title={world.name}
        style={{
          width: 44, height: 44, borderRadius: 10,
          overflow: "hidden", border: `1.5px solid ${C.sidebarBord}`,
          background: "rgba(255,255,255,0.05)",
          cursor: "pointer", padding: 0, display: "block",
          transition: "border-color 0.15s, transform 0.12s",
          transform: hovered ? "scale(1.06)" : "scale(1)",
          borderColor: hovered ? "rgba(0,130,251,0.5)" : C.sidebarBord,
        }}
      >
        {world.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={world.thumbnail_url} alt={world.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <div style={{
            width: "100%", height: "100%",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 14, fontWeight: 600, color: "rgba(232,237,248,0.3)",
          }}>
            {world.name.charAt(0)}
          </div>
        )}
        {isProcessing && (
          <div style={{
            position: "absolute", inset: 0, borderRadius: 10,
            background: "rgba(0,130,251,0.25)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{
              width: 6, height: 6, borderRadius: "50%",
              background: C.blue, animation: "sidePulse 1.2s ease-in-out infinite",
            }} />
          </div>
        )}
      </button>
      {/* On-device origin dot */}
      {isOnDevice && !hovered && (
        <div
          title="Created on-device via ExecuTorch"
          style={{
            position: "absolute", bottom: -2, right: -2,
            width: 10, height: 10, borderRadius: "50%",
            background: "#4DD9FF",
            border: "2px solid #06091A",
            boxShadow: "0 0 6px rgba(77,217,255,0.5)",
            zIndex: 2,
          }}
        />
      )}
      {hovered && (
        <button
          onClick={e => { e.stopPropagation(); onDelete(); }}
          title="Delete"
          style={{
            position: "absolute", top: -4, right: -4,
            width: 16, height: 16, borderRadius: "50%",
            background: "#F87171", border: "none", cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
            zIndex: 2,
          }}
        >
          <span style={{ fontSize: 9, color: "#fff", fontWeight: 700, lineHeight: 1 }}>×</span>
        </button>
      )}
    </div>
  );
}

// ── Bottom input bar ───────────────────────────────────────────────────────────
interface InputBarProps {
  onGenerate: (args: {
    display_name?: string;
    input_type: "image" | "text";
    media_asset_id?: string;
    image_uri?: string;
    text_prompt?: string;
    model_version: "Marble 0.1-mini" | "Marble 0.1-plus";
    _previewUrl?: string;
  }) => Promise<void>;
  isGenerating: boolean;
}

function InputBar({ onGenerate, isGenerating }: InputBarProps) {
  const [mode,         setMode]         = useState<"demo" | "image" | "text">("demo");
  const [prompt,       setPrompt]       = useState("");
  const [imageUrl,     setImageUrl]     = useState("");
  const [imageIsUri,   setImageIsUri]   = useState(false);
  const [uploadedName, setUploadedName] = useState("");
  const [selectedDemo, setSelectedDemo] = useState<number | null>(null);
  const [model,        setModel]        = useState<"Marble 0.1-mini" | "Marble 0.1-plus">("Marble 0.1-plus");
  const [uploading,    setUploading]    = useState(false);
  const [dragOver,     setDragOver]     = useState(false);
  const [error,        setError]        = useState<string | null>(null);
  const [expanded,     setExpanded]     = useState(false);
  const [previewUrl,   setPreviewUrl]   = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (file: File) => {
    setUploading(true); setError(null);
    try {
      const { media_asset_id } = await api.uploadImage(file);
      setImageUrl(media_asset_id); setImageIsUri(false); setUploadedName(file.name);
      setPreviewUrl(URL.createObjectURL(file));
    } catch { setError("Upload failed."); }
    finally { setUploading(false); }
  };

  const handleDemoSelect = (idx: number) => {
    setSelectedDemo(idx);
    setImageUrl(DEMO_SCENES[idx].uri); setImageIsUri(true);
    setUploadedName(DEMO_SCENES[idx].label);
    setPreviewUrl(DEMO_SCENES[idx].uri);
  };

  const canGenerate =
    mode === "text" ? prompt.trim().length > 0 :
    mode === "demo" ? selectedDemo !== null : imageUrl.length > 0;

  const handleSubmit = async () => {
    if (!canGenerate || isGenerating) return;
    setError(null);
    try {
      await onGenerate({
        input_type: mode === "text" ? "text" : "image",
        model_version: model,
        ...(mode === "text" ? { text_prompt: prompt.trim() } :
            mode === "demo" ? (imageIsUri ? { image_uri: imageUrl } : { media_asset_id: imageUrl }) :
            imageIsUri ? { image_uri: imageUrl } : { media_asset_id: imageUrl }),
        ...(previewUrl ? { _previewUrl: previewUrl } : {}),
      });
      setPrompt(""); setImageUrl(""); setUploadedName(""); setSelectedDemo(null); setImageIsUri(false);
      setPreviewUrl(null); setExpanded(false);
    } catch (err) { setError(err instanceof Error ? err.message : "Failed"); }
  };

  const TABS = [
    { id: "demo" as const, label: "Demo" },
    { id: "image" as const, label: "Photo" },
    { id: "text" as const, label: "Text" },
  ];

  return (
    <div style={{
      position: "absolute", bottom: 28, left: "50%",
      transform: "translateX(-50%)",
      width: "min(600px, calc(100vw - 120px))",
      zIndex: 20,
    }}>
      {/* Expanded content */}
      {expanded && (
        <div style={{
          background: "rgba(8,12,30,0.92)",
          backdropFilter: "blur(24px)",
          border: `1px solid ${C.border}`,
          borderRadius: "16px 16px 0 0",
          borderBottom: "none",
          padding: "16px 16px 0",
        }}>
          {/* Tabs */}
          <div style={{ display: "flex", gap: 2, marginBottom: 14 }}>
            {TABS.map(t => (
              <button key={t.id} onClick={() => setMode(t.id)} style={{
                padding: "5px 14px", border: "none", borderRadius: 7, cursor: "pointer",
                background: mode === t.id ? "rgba(0,130,251,0.18)" : "transparent",
                color: mode === t.id ? C.cyan : C.textMuted,
                fontSize: 12, fontWeight: mode === t.id ? 600 : 400,
                fontFamily: "inherit", transition: "all 0.12s",
              }}>{t.label}</button>
            ))}
            {/* Model toggle on right */}
            <div style={{ marginLeft: "auto", display: "flex", gap: 2 }}>
              {(["Marble 0.1-mini", "Marble 0.1-plus"] as const).map((v) => (
                <button key={v} onClick={() => setModel(v)} style={{
                  padding: "5px 10px", border: `1px solid ${model === v ? "rgba(0,130,251,0.4)" : C.border}`,
                  borderRadius: 7, cursor: "pointer",
                  background: model === v ? "rgba(0,130,251,0.12)" : "transparent",
                  color: model === v ? C.cyan : C.textMuted,
                  fontSize: 11, fontWeight: model === v ? 600 : 400,
                  fontFamily: "inherit", transition: "all 0.12s", whiteSpace: "nowrap",
                }}>{v.includes("mini") ? "Mini ~35s" : "Plus ~5m"}</button>
              ))}
            </div>
          </div>

          {/* Demo grid */}
          {mode === "demo" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 14 }}>
              {DEMO_SCENES.map((s, i) => (
                <button key={s.label} onClick={() => handleDemoSelect(i)} style={{
                  position: "relative", overflow: "hidden",
                  height: 56, borderRadius: 8, border: "none", cursor: "pointer", padding: 0,
                  outline: selectedDemo === i ? `2px solid ${C.blue}` : "2px solid transparent",
                  outlineOffset: 1, transition: "outline 0.12s",
                }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.uri} alt={s.label} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  <div style={{
                    position: "absolute", inset: 0,
                    background: selectedDemo === i ? "rgba(0,130,251,0.3)" : "rgba(0,0,0,0.4)",
                    display: "flex", alignItems: "flex-end", padding: "4px 6px",
                  }}>
                    <span style={{ fontSize: 8, fontWeight: 700, color: "#fff", letterSpacing: "0.06em" }}>
                      {s.label.toUpperCase()}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Photo upload */}
          {mode === "image" && (
            <div
              onClick={() => !uploading && fileRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f?.type.startsWith("image/")) handleFileSelect(f); }}
              style={{
                border: `1.5px dashed ${dragOver ? C.blue : C.border}`,
                borderRadius: 10, padding: "20px", textAlign: "center",
                cursor: "pointer", marginBottom: 14,
                background: dragOver ? "rgba(0,130,251,0.06)" : C.inputBg,
                transition: "all 0.14s",
              }}
            >
              {uploading
                ? <Loader2 className="animate-spin" style={{ width: 18, height: 18, color: C.blue, margin: "0 auto 6px", display: "block" }} />
                : <Upload style={{ width: 18, height: 18, color: uploadedName ? C.blue : "rgba(232,237,248,0.2)", margin: "0 auto 6px", display: "block" }} />
              }
              <div style={{ fontSize: 12, color: uploadedName ? C.cyan : C.textSub }}>
                {uploading ? "Uploading…" : uploadedName || "Drop a photo or click to browse"}
              </div>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }}
            onChange={e => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }} />

          {/* Text prompt */}
          {mode === "text" && (
            <textarea
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="A misty forest at golden hour, dense ferns, shafts of light…"
              rows={3}
              style={{
                width: "100%", padding: "10px 12px", borderRadius: 9,
                border: `1px solid ${C.border}`, background: C.inputBg,
                color: C.text, fontSize: 13, fontFamily: "inherit",
                resize: "none", outline: "none", boxSizing: "border-box",
                lineHeight: 1.6, marginBottom: 14, caretColor: C.blue,
              }}
            />
          )}

          {error && <div style={{ fontSize: 11, color: C.errorText, marginBottom: 8 }}>{error}</div>}
        </div>
      )}

      {/* Main pill bar */}
      <div style={{
        background: "rgba(8,12,30,0.92)",
        backdropFilter: "blur(24px)",
        border: `1px solid ${C.border}`,
        borderRadius: expanded ? "0 0 16px 16px" : 16,
        padding: "10px 12px",
        display: "flex", alignItems: "center", gap: 8,
        boxShadow: "0 8px 40px rgba(0,0,0,0.5)",
      }}>
        {/* Expand toggle */}
        <button
          onClick={() => setExpanded(v => !v)}
          style={{
            padding: "7px 14px", border: `1px solid ${C.border}`,
            borderRadius: 10, background: expanded ? "rgba(0,130,251,0.15)" : C.inputBg,
            color: expanded ? C.cyan : C.textSub,
            fontSize: 12, fontFamily: "inherit", cursor: "pointer",
            display: "flex", alignItems: "center", gap: 5, flexShrink: 0,
            transition: "all 0.14s",
          }}
        >
          <span>{mode.charAt(0).toUpperCase() + mode.slice(1)}</span>
          <ChevronRight style={{
            width: 12, height: 12,
            transform: expanded ? "rotate(-90deg)" : "rotate(90deg)",
            transition: "transform 0.2s",
          }} />
        </button>

        {/* Inline hint / selection indicator */}
        <div style={{ flex: 1, fontSize: 12, color: C.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selectedDemo !== null && mode === "demo" ? DEMO_SCENES[selectedDemo].label :
           uploadedName && mode === "image" ? uploadedName :
           prompt && mode === "text" ? prompt :
           "Choose a scene or describe one…"}
        </div>

        {/* Generate */}
        <button
          onClick={handleSubmit}
          disabled={!canGenerate || isGenerating}
          style={{
            padding: "8px 20px", borderRadius: 10, flexShrink: 0,
            background: (!canGenerate || isGenerating) ? "rgba(255,255,255,0.06)" : C.gradBtn,
            color: (!canGenerate || isGenerating) ? C.textMuted : "#fff",
            border: "none", fontSize: 12, fontWeight: 600, letterSpacing: "-0.01em",
            cursor: (!canGenerate || isGenerating) ? "not-allowed" : "pointer",
            display: "flex", alignItems: "center", gap: 6, fontFamily: "inherit",
            boxShadow: (!canGenerate || isGenerating) ? "none" : "0 2px 12px rgba(0,130,251,0.4)",
            transition: "opacity 0.15s",
          }}
        >
          {isGenerating
            ? <><Loader2 className="animate-spin" style={{ width: 12, height: 12 }} />Generating…</>
            : "Generate World"
          }
        </button>
      </div>
    </div>
  );
}

// ── Main dashboard ─────────────────────────────────────────────────────────────
function DashboardInner() {
  const queryClient  = useQueryClient();
  const searchParams = useSearchParams();
  const router       = useRouter();
  const newId        = searchParams.get("new") ? Number(searchParams.get("new")) : null;

  const [isGenerating,      setIsGenerating]      = useState(false);
  const [activeWorldId,     setActiveWorldId]     = useState<number | null>(newId);
  const [phraseIdx,         setPhraseIdx]         = useState(0);
  const [activePipelineJob, setActivePipelineJob] = useState<GenerationJobRow | null>(null);
  const [allPipelineJobs,   setAllPipelineJobs]   = useState<GenerationJobRow[]>([]);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [pipelineBlobUrl,   setPipelineBlobUrl]   = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["worlds"],
    queryFn: api.listWorlds,
    refetchInterval: 8000,
  });

  const worlds: World[] = data?.worlds ?? [];
  const processingWorld = worlds.find(w => w.status === "processing" || w.status === "pending");
  const activeWorld     = activeWorldId ? worlds.find(w => w.id === activeWorldId) ?? null : null;
  const hasPipelineSteps = (activePipelineJob?.pipeline?.steps?.length ?? 0) > 0;
  const isThinking       = isGenerating || !!(processingWorld) || !!(activePipelineJob);

  // Async fetch of pipeline cutout from Supabase Storage (authenticated download)
  // Uses cutout (transparent PNG) instead of source for silhouette orbit effect.
  const pipelineCutoutPath = activePipelineJob?.cutout_image_path ?? null;
  useEffect(() => {
    if (!pipelineCutoutPath) return;
    fetchPipelineImageBlob(pipelineCutoutPath).then(url => {
      if (url) setPipelineBlobUrl(url);
    });
  }, [pipelineCutoutPath]);

  // Resolve input photo URL for the orbit animation.
  // Priority: web preview blob URL > backend input_url > Supabase cutout blob > null.
  const orbitPhotoUrl =
    pendingPreviewUrl ||
    processingWorld?.input_url ||
    pipelineBlobUrl ||
    null;
  // True when showing a transparent cutout PNG (from mobile pipeline)
  const orbitIsCutout = !pendingPreviewUrl && !processingWorld?.input_url && !!pipelineBlobUrl;

  // Build set of world IDs that were created via on-device pipeline
  const onDeviceWorldIds = new Set(
    allPipelineJobs
      .filter(j => j.world_id !== null)
      .map(j => j.world_id!)
  );

  // Stream the currently processing world for live progress
  useWorldStream(processingWorld?.id ?? null, processingWorld?.status);

  // Fetch all pipeline jobs for origin badges + stats
  useEffect(() => {
    fetchAllPipelineJobs().then(setAllPipelineJobs);
  }, []);

  // Supabase Realtime — pipeline INSERT + UPDATE
  useEffect(() => {
    const unsub = subscribeToPipelineUpdates(
      (job) => {
        // Pipeline started (INSERT)
        setActivePipelineJob(job);
        queryClient.invalidateQueries({ queryKey: ["worlds"] });
      },
      (job) => {
        // Step update (UPDATE)
        setActivePipelineJob(job);
        queryClient.invalidateQueries({ queryKey: ["worlds"] });

        // On completion, navigate after a brief delay to show final state
        if (job.status === "complete" && job.world_id) {
          const worldId = job.world_id;
          setActiveWorldId(worldId);
          const navParams = new URLSearchParams();
          if (job.cutout_image_path) navParams.set("cutoutPath", job.cutout_image_path);
          if (job.pipeline?.prompt) navParams.set("prompt", job.pipeline.prompt);
          const qs = navParams.toString();
          setTimeout(() => {
            setActivePipelineJob(null);
            router.push(`/dashboard/${worldId}${qs ? `?${qs}` : ""}`);
          }, 3000);
        } else if (job.status === "failed") {
          setTimeout(() => setActivePipelineJob(null), 5000);
        }
      },
    );
    return unsub;
  }, [queryClient, router]);

  // Rotate thinking phrases
  useEffect(() => {
    if (!isThinking) return;
    const id = setInterval(() => setPhraseIdx(i => (i + 1) % THINKING_PHRASES.length), 2800);
    return () => clearInterval(id);
  }, [isThinking]);

  // Auto-navigate to world viewer when generation completes
  useEffect(() => {
    if (!activeWorld) return;
    if (activeWorld.status === "complete") {
      setPendingPreviewUrl(null);
      // Pass cutout path if available from active pipeline job
      const navParams = new URLSearchParams();
      if (activePipelineJob?.cutout_image_path) navParams.set("cutoutPath", activePipelineJob.cutout_image_path);
      if (activePipelineJob?.pipeline?.prompt) navParams.set("prompt", activePipelineJob.pipeline.prompt);
      const qs = navParams.toString();
      router.push(`/dashboard/${activeWorld.id}${qs ? `?${qs}` : ""}`);
    }
  }, [activeWorld, router, activePipelineJob]);

  const handleGenerate = useCallback(async (args: Parameters<InputBarProps["onGenerate"]>[0]) => {
    const { _previewUrl, ...apiArgs } = args;
    if (_previewUrl) setPendingPreviewUrl(_previewUrl);
    setIsGenerating(true);
    try {
      const world = await api.createWorld(apiArgs);
      setActiveWorldId(world.id);
      queryClient.invalidateQueries({ queryKey: ["worlds"] });
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  }, [queryClient]);

  const handleDeleteWorld = useCallback(async (world: World) => {
    if (!window.confirm(`Delete "${world.name}"?`)) return;
    try {
      await api.deleteWorld(world.id);
      if (activeWorldId === world.id) setActiveWorldId(null);
      queryClient.invalidateQueries({ queryKey: ["worlds"] });
    } catch (err) { console.error(err); }
  }, [activeWorldId, queryClient]);

  return (
    <div style={{
      height: "100vh", width: "100vw",
      background: C.bg,
      color: C.text,
      fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif',
      overflow: "hidden", position: "relative",
      display: "flex",
    }}>

      {/* ── Left icon sidebar ── */}
      <aside style={{
        width: 64, flexShrink: 0,
        borderRight: `1px solid ${C.sidebarBord}`,
        background: C.sidebar,
        display: "flex", flexDirection: "column",
        alignItems: "center",
        padding: "16px 0",
        gap: 14,
        zIndex: 10,
        overflowY: "auto",
        overflowX: "hidden",
      }}>
        <div style={{ width: 32, height: 1, background: C.sidebarBord }} />

        {/* World list in sidebar */}
        {isLoading ? (
          <Loader2 className="animate-spin" style={{ width: 14, height: 14, color: C.textMuted }} />
        ) : (
          worlds.map(w => (
            <WorldThumb
              key={w.id}
              world={w}
              onClick={() => {
                const pJob = allPipelineJobs.find(j => j.world_id === w.id);
                const cutoutQs = pJob?.cutout_image_path ? `?cutoutPath=${encodeURIComponent(pJob.cutout_image_path)}` : "";
                router.push(`/dashboard/${w.id}${cutoutQs}`);
              }}
              onDelete={() => handleDeleteWorld(w)}
              isOnDevice={onDeviceWorldIds.has(w.id)}
            />
          ))
        )}
      </aside>

      {/* ── Main canvas ── */}
      <main style={{ flex: 1, position: "relative", overflow: "hidden" }}>

        {/* Particles — always present, DepthGrid layered during generation */}
        <ParticleCanvas />
        {isThinking && <DepthGrid active opacity={0.4} />}

        {/* Dark radial bg */}
        <div style={{
          position: "absolute", inset: 0,
          background: "radial-gradient(ellipse 80% 70% at 50% 50%, rgba(0,60,160,0.12) 0%, transparent 70%)",
          pointerEvents: "none",
        }} />

        {/* Centered content — blob + orbit + text */}
        <div style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, calc(-50% - 30px))",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          maxWidth: "calc(100vw - 96px)",
          pointerEvents: "none",
        }}>

          {/* Blob + orbiting elements + text column */}
          <div style={{
            display: "flex", flexDirection: "column", alignItems: "center",
            gap: 0, pointerEvents: "none",
          }}>
            {/* Glow rings when thinking */}
            {isThinking && (
              <>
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
              </>
            )}

            {/* Blob wrapper — positioned for orbit + word cloud */}
            <div style={{ position: "relative", overflow: "visible" }}>

              {/* 3D orbiting element — ALWAYS visible during generation */}
              {isThinking && (
                <DashOrbitElement photoUrl={orbitPhotoUrl} isCutout={orbitIsCutout} cx={120} cy={120} />
              )}

              {/* Prompt word cloud — fragments inside + outside the blob */}
              {isThinking && (() => {
                const words = extractPromptWords(processingWorld?.prompt ?? activePipelineJob?.pipeline?.prompt);
                if (words.length === 0) return null;
                const cx = 120;
                const cy = 120;
                return WORD_SPOTS.map((spot, i) => {
                  const word = words[i % words.length];
                  if (!word) return null;
                  const isInside = Math.abs(spot.x) < 50 && Math.abs(spot.y) < 50;
                  return (
                    <span
                      key={i}
                      style={{
                        position: "absolute",
                        left: cx + spot.x, top: cy + spot.y,
                        fontSize: spot.size,
                        color: isInside ? "rgba(150,210,255,0.25)" : "rgba(100,180,255,0.35)",
                        fontStyle: "italic", fontWeight: 300,
                        pointerEvents: "none", whiteSpace: "nowrap",
                        animation: "wordDrift 6s ease-in-out infinite",
                        animationDelay: `${i * 0.7}s`,
                        zIndex: isInside ? 1 : 3,
                        textShadow: isInside ? "none" : "0 0 20px rgba(0,130,251,0.3)",
                      }}
                    >
                      {word}
                    </span>
                  );
                });
              })()}

              <LiquidGlassBlob
                isAnimating={isThinking}
                brightEnv
                size={240}
              />
            </div>

            {/* Status text */}
            <div style={{ marginTop: -8, textAlign: "center" }}>
              {isThinking ? (
                <span className="dash-grad-thinking">
                  {THINKING_PHRASES[phraseIdx]}
                </span>
              ) : (
                <span className="dash-grad-idle">
                  {worlds.length > 0 ? "Generate a new world" : "Generate your first world"}
                </span>
              )}

              {/* Full prompt quote — below status text */}
              {isThinking && (processingWorld?.prompt ?? activePipelineJob?.pipeline?.prompt) && (
                <div style={{
                  fontSize: 12, fontStyle: "italic",
                  color: "rgba(200,220,255,0.55)",
                  marginTop: 8, maxWidth: 420,
                  animation: "promptFade 3s ease-in-out infinite",
                  lineHeight: 1.5,
                }}>
                  &ldquo;{processingWorld?.prompt ?? activePipelineJob?.pipeline?.prompt}&rdquo;
                </div>
              )}

              {/* Live progress message */}
              {processingWorld?.error && processingWorld.status === "processing" && (
                <div style={{ fontSize: 11, color: "rgba(0,200,255,0.6)", marginTop: 5 }}>
                  {processingWorld.error}
                </div>
              )}

              {!isThinking && worlds.length === 0 && (
                <div style={{ fontSize: 12, color: C.textMuted, marginTop: 6 }}>
                  Choose a scene below or describe your world
                </div>
              )}

              {!isThinking && worlds.length > 0 && (
                <div style={{ fontSize: 11, color: C.textMuted, marginTop: 5 }}>
                  {worlds.length} world{worlds.length !== 1 ? "s" : ""} — click any thumbnail to explore
                </div>
              )}

            </div>
          </div>
        </div>

        {/* Bottom input bar */}
        <InputBar onGenerate={handleGenerate} isGenerating={isGenerating} />
      </main>

      <style>{`
        @keyframes glowRing1 {
          0%, 100% { transform: scale(1) rotate(0deg);   opacity: 0.5; }
          50%       { transform: scale(1.35) rotate(180deg); opacity: 0.85; }
        }
        @keyframes glowRing2 {
          0%, 100% { transform: scale(1.1) rotate(360deg); opacity: 0.35; }
          50%       { transform: scale(1.45) rotate(180deg); opacity: 0.65; }
        }
        @keyframes textPulse {
          0%, 100% { opacity: 0.6; }
          50%       { opacity: 1; }
        }
        @keyframes sidePulse {
          0%, 100% { opacity: 0.4; transform: scale(1); }
          50%       { opacity: 1; transform: scale(1.4); }
        }
        /* 3D elliptical orbit — dramatic perspective with depth cues */
        @keyframes orbitX {
          0%   { transform: translateX(160px); }
          25%  { transform: translateX(0px); }
          50%  { transform: translateX(-160px); }
          75%  { transform: translateX(0px); }
          100% { transform: translateX(160px); }
        }
        @keyframes orbitY {
          0%   { transform: translateY(0px) scale(1) rotate(0deg); }
          25%  { transform: translateY(-50px) scale(0.65) rotate(-4deg); }
          50%  { transform: translateY(0px) scale(1) rotate(0deg); }
          75%  { transform: translateY(50px) scale(1.22) rotate(4deg); }
          100% { transform: translateY(0px) scale(1) rotate(0deg); }
        }
        /* Orbit trail ring pulse */
        @keyframes trailPulse {
          0%, 100% { opacity: 0.4; transform: rotateX(68deg) scale(1); }
          50%      { opacity: 0.8; transform: rotateX(68deg) scale(1.04); }
        }
        /* Glow trail behind orbiter */
        @keyframes trailGlow {
          0%, 100% { opacity: 0.5; }
          50%      { opacity: 0.9; }
        }
        /* Placeholder orb pulse */
        @keyframes orbPulse {
          0%, 100% { transform: scale(1); box-shadow: 0 0 40px rgba(0,130,251,0.45), 0 0 80px rgba(0,200,255,0.12), inset 0 0 20px rgba(255,255,255,0.08); }
          50%      { transform: scale(1.08); box-shadow: 0 0 55px rgba(0,130,251,0.6), 0 0 100px rgba(0,200,255,0.2), inset 0 0 25px rgba(255,255,255,0.12); }
        }
        /* Word cloud — individual word fade + drift */
        @keyframes wordDrift {
          0%, 100% { opacity: 0; transform: translateY(8px); }
          20%, 80% { opacity: 1; transform: translateY(0); }
        }
        @keyframes promptFade {
          0%, 100% { opacity: 0.4; }
          50%      { opacity: 0.75; }
        }
        /* Gradient text — CSS class avoids background/backgroundClip shorthand conflict */
        .dash-grad-thinking {
          display: block;
          font-size: 14px; font-weight: 600; letter-spacing: -0.01em;
          background: linear-gradient(90deg, #4DD9FF 0%, #fff 50%, #0082FB 100%);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
          background-clip: text;
          animation: textPulse 2.5s ease-in-out infinite;
        }
        .dash-grad-idle {
          display: block;
          font-size: 15px; font-weight: 600; letter-spacing: -0.015em; opacity: 0.85;
          background: linear-gradient(135deg, #E8EDF8 30%, #4DD9FF 100%);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
          background-clip: text;
        }
      `}</style>
    </div>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={
      <div style={{
        height: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        background: "#06091A", color: "rgba(232,237,248,0.35)",
        fontFamily: '"DM Sans", system-ui, sans-serif', fontSize: 13,
      }}>
        <LiquidGlassBlob isAnimating={false} brightEnv size={120} />
      </div>
    }>
      <DashboardInner />
    </Suspense>
  );
}
