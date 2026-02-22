"use client";

import React, { useEffect, useRef } from "react";
import { Download } from "lucide-react";
import { LiquidGlassBlob } from "./LiquidGlassBlob";
import { SplatViewer }     from "./SplatViewer";
import { World } from "@/lib/api";

// ── Word cloud for processing overlay ──────────────────────────────────────────
const WORD_SPOTS_V = [
  { x: -15, y: -10, size: 10 },    // inside blob
  { x: 140, y: -20, size: 11 },    // outside, right
  { x: -145, y: 8, size: 10 },     // outside, left
  { x: 10, y: 18, size: 9 },       // inside blob
  { x: 120, y: 55, size: 10 },     // outside, bottom-right
  { x: -110, y: -45, size: 9 },    // outside, upper-left
];

function extractPromptWords(prompt: string | null | undefined): string[] {
  if (!prompt) return [];
  return prompt.split(/\s+/)
    .filter(w => w.length > 3)
    .map(w => w.replace(/[.,;:!?"'()[\]{}]/g, ""))
    .filter(w => w.length > 0);
}

// <model-viewer> is a Google web component loaded via CDN script in layout.tsx.
// Use createElement to avoid JSX namespace collision with React 19.
type ModelViewerProps = {
  src: string; alt: string; style?: React.CSSProperties;
  "camera-controls"?: ""; "auto-rotate"?: ""; "auto-rotate-delay"?: string;
  "rotation-per-second"?: string; "shadow-intensity"?: string; exposure?: string;
};
const ModelViewer = (props: ModelViewerProps) =>
  React.createElement("model-viewer", props as Record<string, unknown>);

interface Props {
  world: World | null;
}

export function WorldViewer({ world }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef   = useRef<number>(0);

  const isProcessing = world?.status === "processing" || world?.status === "pending";
  const isComplete   = world?.status === "complete";
  const isEmpty      = !world;

  // Asset priority: splat (navigable) > GLB mesh (collider only) > thumbnail
  const splatAsset  = world?.assets?.find(a =>
    a.asset_type === "splat_500k" || a.asset_type === "splat_full" || a.asset_type === "splat_100k"
  );
  const glbAsset    = world?.assets?.find(a => a.asset_type === "mesh_glb");
  const has3D = !!(splatAsset || glbAsset);

  // Animated particle canvas — always rendered as background atmosphere
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width  = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const N = 90;
    const pts = Array.from({ length: N }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random(),
      s: 0.25 + Math.random() * 0.75,
    }));

    let t = 0;
    const draw = () => {
      const { width: w, height: h } = canvas;
      ctx.clearRect(0, 0, w, h);

      pts.forEach(p => {
        const x   = (p.x + Math.sin(t * 0.22 + p.r * 6.28) * 0.04) * w;
        const y   = (p.y + Math.cos(t * 0.16 + p.r * 4.71) * 0.03) * h;
        const a   = 0.08 + 0.14 * Math.sin(t * 0.45 + p.r * 3.14);
        const hue = 198 + 44 * p.r;

        ctx.beginPath();
        ctx.arc(x, y, 1.4 * p.s, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${hue}, 90%, 72%, ${a})`;
        ctx.fill();
      });

      t += 0.013;
      animRef.current = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animRef.current);
    };
  }, []);

  return (
    <div style={{ width: "100%", height: "100%", position: "relative", background: "#080D18" }}>

      {/* Particle canvas — always present as background atmosphere */}
      <canvas
        ref={canvasRef}
        style={{
          position: "absolute", inset: 0, width: "100%", height: "100%",
          // Fade canvas behind 3D viewer when a mesh is loaded
          opacity: isComplete && has3D ? 0 : 1,
          transition: "opacity 0.6s ease",
        }}
      />

      {/* ── Splat Viewer — navigable Gaussian splat (preferred) ── */}
      {isComplete && splatAsset && (
        <SplatViewer url={splatAsset.url} />
      )}

      {/* ── 3D Mesh Viewer — collider GLB fallback when no splat ── */}
      {isComplete && !splatAsset && glbAsset && (
        <ModelViewer
          src={glbAsset.url}
          alt={world!.name}
          camera-controls=""
          auto-rotate=""
          auto-rotate-delay="1000"
          rotation-per-second="20deg"
          shadow-intensity="1"
          exposure="1"
          style={{
            position: "absolute", inset: 0,
            width: "100%", height: "100%",
            background: "transparent",
          }}
        />
      )}

      {/* ── Thumbnail fallback (no splat and no GLB) ── */}
      {isComplete && !splatAsset && !glbAsset && world!.thumbnail_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={world!.thumbnail_url}
          alt={world!.name}
          style={{
            position: "absolute", inset: 0,
            width: "100%", height: "100%",
            objectFit: "cover",
            opacity: 0.9,
          }}
        />
      )}

      {/* ── Processing overlay ── */}
      {isProcessing && (() => {
        const words = extractPromptWords(world?.prompt);
        return (
          <div style={{
            position: "absolute", top: "50%", left: "50%",
            transform: "translate(-50%, -50%)",
            display: "flex", flexDirection: "column", alignItems: "center", gap: 10,
            textAlign: "center",
          }}>
            {/* Blob + CSS glow rings + orbit + word cloud */}
            <div style={{ position: "relative", width: 220, height: 220, overflow: "visible" }}>
              {/* Glow ring 1 — blue → cyan, slow clockwise pulse */}
              <div style={{
                position: "absolute", inset: -24, borderRadius: "50%",
                background: "radial-gradient(circle at 30% 40%, rgba(0,130,251,0.50), rgba(0,200,255,0.38), transparent 68%)",
                filter: "blur(48px)",
                animation: "glowBlob1 4s ease-in-out infinite",
                pointerEvents: "none",
              }} />
              {/* Glow ring 2 — cyan → blue, counter-clockwise, offset */}
              <div style={{
                position: "absolute", inset: -24, borderRadius: "50%",
                background: "radial-gradient(circle at 70% 60%, rgba(0,200,255,0.38), rgba(0,100,220,0.28), transparent 68%)",
                filter: "blur(60px)",
                animation: "glowBlob2 5s ease-in-out infinite 0.5s",
                pointerEvents: "none",
              }} />

              {/* 3D orbiting element — ALWAYS visible during processing */}
              {(() => {
                const hasPhoto = !!world?.input_url;
                return (
                  <>
                    {/* Orbit trail — ghostly elliptical ring */}
                    <div style={{
                      position: "absolute",
                      top: 110 - 50, left: 110 - 140,
                      width: 280, height: 100,
                      borderRadius: "50%",
                      border: "1px solid rgba(77,217,255,0.08)",
                      boxShadow: "0 0 28px rgba(0,130,251,0.06), inset 0 0 18px rgba(0,200,255,0.04)",
                      transform: "rotateX(68deg)",
                      pointerEvents: "none", zIndex: 3,
                      animation: "trailPulse 6s ease-in-out infinite",
                    }} />
                    {/* Glow trail — follows orbiter with soft blur */}
                    <div style={{
                      position: "absolute", top: 110, left: 110,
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
                            animation: "trailGlow 6.5s ease-in-out infinite",
                          }} />
                        </div>
                      </div>
                    </div>
                    {/* Orbiting element */}
                    <div style={{
                      position: "absolute", top: 110, left: 110,
                      width: 0, height: 0, zIndex: 5, pointerEvents: "none",
                    }}>
                      <div style={{ animation: "orbitX 6.5s ease-in-out infinite" }}>
                        <div style={{ animation: "orbitY 6.5s ease-in-out infinite" }}>
                          {hasPhoto ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={world!.input_url!}
                              alt="Input"
                              style={{
                                width: 64, height: 64, objectFit: "cover",
                                marginLeft: -32, marginTop: -32,
                                borderRadius: 12,
                                border: "1.5px solid rgba(255,255,255,0.22)",
                                boxShadow: "0 0 36px rgba(0,130,251,0.5), 0 0 70px rgba(0,200,255,0.15), 0 8px 28px rgba(0,0,0,0.4)",
                              }}
                            />
                          ) : (
                            /* Frosted glass orb placeholder */
                            <div style={{
                              width: 48, height: 48,
                              marginLeft: -24, marginTop: -24,
                              borderRadius: "50%",
                              background: "linear-gradient(135deg, rgba(0,130,251,0.35) 0%, rgba(77,217,255,0.2) 50%, rgba(0,100,220,0.3) 100%)",
                              border: "1.5px solid rgba(255,255,255,0.15)",
                              boxShadow: "0 0 36px rgba(0,130,251,0.45), 0 0 70px rgba(0,200,255,0.12), inset 0 0 18px rgba(255,255,255,0.08)",
                              backdropFilter: "blur(12px)",
                              WebkitBackdropFilter: "blur(12px)",
                              animation: "orbPulse 2.5s ease-in-out infinite",
                            }}>
                              <div style={{
                                position: "absolute", top: 7, left: 9,
                                width: 15, height: 10, borderRadius: "50%",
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
              })()}

              {/* Prompt word cloud — fragments inside + outside the blob */}
              {words.length > 0 && WORD_SPOTS_V.map((spot, i) => {
                const word = words[i % words.length];
                if (!word) return null;
                const isInside = Math.abs(spot.x) < 50 && Math.abs(spot.y) < 50;
                return (
                  <span
                    key={i}
                    style={{
                      position: "absolute",
                      left: 110 + spot.x, top: 110 + spot.y,
                      fontSize: spot.size,
                      color: isInside ? "rgba(150,210,255,0.22)" : "rgba(100,180,255,0.3)",
                      fontStyle: "italic", fontWeight: 300,
                      pointerEvents: "none", whiteSpace: "nowrap",
                      animation: "wordDrift 6s ease-in-out infinite",
                      animationDelay: `${i * 0.7}s`,
                      zIndex: isInside ? 1 : 3,
                      textShadow: isInside ? "none" : "0 0 16px rgba(0,130,251,0.25)",
                    }}
                  >
                    {word}
                  </span>
                );
              })}

              <div style={{ position: "relative", zIndex: 2 }}>
                <LiquidGlassBlob isAnimating size={220} />
              </div>
            </div>

            {/* Gradient text label — breathes with the blob */}
            <div style={{
              fontSize: 13, fontWeight: 600, letterSpacing: "-0.01em",
              background: "linear-gradient(90deg, #4AB0FF 0%, #00C8FF 50%, #0082FB 100%)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
              backgroundClip: "text",
              animation: "textPulse 2.5s ease-in-out infinite",
            }}>
              {world?.name ?? "Generating world…"}
            </div>

            {/* Prompt quote below name */}
            {world?.prompt && (
              <div style={{
                fontSize: 11, fontStyle: "italic",
                color: "rgba(200,220,255,0.5)",
                maxWidth: 300,
                overflow: "hidden", textOverflow: "ellipsis",
                display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
                animation: "promptFade 3s ease-in-out infinite",
                lineHeight: 1.5, marginTop: -2,
              }}>
                &ldquo;{world.prompt}&rdquo;
              </div>
            )}

            {/* Live progress from WorldLabs metadata */}
            {world?.error && world.status === "processing" ? (
              <div style={{ fontSize: 10, color: "rgba(0,200,255,0.65)", marginTop: -4 }}>
                {world.error}
              </div>
            ) : (
              <div style={{ fontSize: 10, color: "rgba(228,232,240,0.35)", marginTop: -4 }}>
                {world?.model_version?.toLowerCase().includes("plus") ? "~5 min · Plus model" : "~35 sec · Mini model"}
              </div>
            )}

            {/* Details row */}
            <div style={{
              display: "flex", gap: 8, alignItems: "center",
              fontSize: 9, color: "rgba(228,232,240,0.22)", letterSpacing: "0.04em",
            }}>
              <span>{world?.model_version ?? ""}</span>
              {world?.input_type && <><span>·</span><span style={{ textTransform: "capitalize" }}>{world.input_type}</span></>}
              {world?.operation_id && <><span>·</span><span style={{ fontFamily: "monospace" }}>{world.operation_id.slice(0, 8)}…</span></>}
            </div>
          </div>
        );
      })()}

      <style>{`
        @keyframes glowBlob1 {
          0%, 100% { transform: scale(1)   rotate(0deg);   opacity: 0.45; }
          50%       { transform: scale(1.3) rotate(180deg); opacity: 0.70; }
        }
        @keyframes glowBlob2 {
          0%, 100% { transform: scale(1.1) rotate(360deg); opacity: 0.30; }
          50%       { transform: scale(1.4) rotate(180deg); opacity: 0.55; }
        }
        @keyframes textPulse {
          0%, 100% { opacity: 0.65; }
          50%       { opacity: 1.00; }
        }
        /* 3D elliptical orbit — dramatic perspective with depth cues */
        @keyframes orbitX {
          0%   { transform: translateX(145px); }
          25%  { transform: translateX(0px); }
          50%  { transform: translateX(-145px); }
          75%  { transform: translateX(0px); }
          100% { transform: translateX(145px); }
        }
        @keyframes orbitY {
          0%   { transform: translateY(0px) scale(1) rotate(0deg); }
          25%  { transform: translateY(-45px) scale(0.65) rotate(-4deg); }
          50%  { transform: translateY(0px) scale(1) rotate(0deg); }
          75%  { transform: translateY(45px) scale(1.22) rotate(4deg); }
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
          0%, 100% { transform: scale(1); box-shadow: 0 0 36px rgba(0,130,251,0.45), 0 0 70px rgba(0,200,255,0.12), inset 0 0 18px rgba(255,255,255,0.08); }
          50%      { transform: scale(1.08); box-shadow: 0 0 50px rgba(0,130,251,0.6), 0 0 90px rgba(0,200,255,0.2), inset 0 0 22px rgba(255,255,255,0.12); }
        }
        /* Word cloud — individual word fade + drift */
        @keyframes wordDrift {
          0%, 100% { opacity: 0; transform: translateY(6px); }
          20%, 80% { opacity: 1; transform: translateY(0); }
        }
        @keyframes promptFade {
          0%, 100% { opacity: 0.4; }
          50%      { opacity: 0.75; }
        }
      `}</style>

      {/* ── Empty state ── */}
      {isEmpty && (
        <div style={{
          position: "absolute", top: "50%", left: "50%",
          transform: "translate(-50%, -50%)",
          textAlign: "center", pointerEvents: "none",
        }}>
          <div style={{ fontSize: 11, color: "rgba(228,232,240,0.22)", letterSpacing: "0.03em" }}>
            Select a scene and generate
          </div>
        </div>
      )}

      {/* ── World info badge — bottom left ── */}
      {isComplete && (
        <div style={{
          position: "absolute", bottom: 16, left: 16,
          background: "rgba(6,10,22,0.72)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 9, padding: "7px 12px",
          boxShadow: "0 4px 16px rgba(0,0,0,0.24)",
        }}>
          <div style={{ fontSize: 12, fontWeight: 500, color: "#E8EAF0", letterSpacing: "-0.01em" }}>
            {world!.name}
          </div>
          <div style={{ fontSize: 9.5, color: "rgba(232,234,240,0.55)", marginTop: 2 }}>
            {world!.model_version}
            {splatAsset && <span style={{ color: "#4DD9FF", marginLeft: 6 }}>· navigable splat</span>}
            {!splatAsset && glbAsset && <span style={{ color: "#4DD9FF", marginLeft: 6 }}>· 3D mesh</span>}
          </div>
        </div>
      )}

      {/* ── Asset download links — bottom right ── */}
      {isComplete && world!.assets && world!.assets.length > 0 && (
        <div style={{
          position: "absolute", bottom: 16, right: 16,
          display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end",
        }}>
          {world!.assets.map(a => (
            <a
              key={a.id}
              href={a.url.startsWith("https://") ? a.url : "#"}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "flex", alignItems: "center", gap: 4,
                fontSize: 9.5, color: "#60B4FF",
                background: "rgba(0,130,251,0.12)",
                border: "1px solid rgba(0,130,251,0.22)",
                backdropFilter: "blur(8px)",
                WebkitBackdropFilter: "blur(8px)",
                borderRadius: 6, padding: "4px 9px",
                textDecoration: "none", fontWeight: 500,
              }}
            >
              <Download style={{ width: 8, height: 8 }} />
              {a.asset_type}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
