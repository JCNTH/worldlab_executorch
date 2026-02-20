"use client";

import React, { useEffect, useRef } from "react";
import { Download } from "lucide-react";
import { GeneratingOrb } from "./GeneratingOrb";
import { OrbHalo }       from "./OrbHalo";
import { SplatViewer }   from "./SplatViewer";
import { World } from "@/lib/api";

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
      {isProcessing && (
        <div style={{
          position: "absolute", top: "50%", left: "50%",
          transform: "translate(-50%, -50%)",
          display: "flex", flexDirection: "column", alignItems: "center", gap: 16,
          textAlign: "center",
        }}>
          {/* Orb + curl particle halo */}
          <div style={{ position: "relative", width: 160, height: 160 }}>
            {/* Curl particles orbit in a ring around the orb */}
            <OrbHalo size={340} orbRadius={72} />
            {/* Glossy WebGL sphere */}
            <div style={{
              position: "absolute",
              top: "50%", left: "50%",
              transform: "translate(-50%, -50%)",
              filter: "drop-shadow(0 0 28px rgba(0,120,255,0.50))",
            }}>
              <GeneratingOrb size={160} />
            </div>
          </div>

          {/* Status text */}
          <div>
            <div style={{ fontSize: 13, color: "rgba(228,232,240,0.85)", fontWeight: 500, letterSpacing: "-0.01em" }}>
              {world?.name ?? "Generating world…"}
            </div>
            {/* Live progress from WorldLabs metadata */}
            {world?.error && world.status === "processing" ? (
              <div style={{ fontSize: 10, color: "rgba(0,200,255,0.65)", marginTop: 4 }}>
                {world.error}
              </div>
            ) : (
              <div style={{ fontSize: 10, color: "rgba(228,232,240,0.38)", marginTop: 4 }}>
                {world?.model_version?.toLowerCase().includes("plus") ? "~5 min · Plus model" : "~35 sec · Mini model"}
              </div>
            )}
          </div>

          {/* Details row */}
          <div style={{
            display: "flex", gap: 10, alignItems: "center",
            fontSize: 9, color: "rgba(228,232,240,0.28)", letterSpacing: "0.04em",
          }}>
            <span>{world?.model_version ?? ""}</span>
            {world?.input_type && <><span>·</span><span style={{ textTransform: "capitalize" }}>{world.input_type}</span></>}
            {world?.operation_id && <><span>·</span><span style={{ fontFamily: "monospace" }}>{world.operation_id.slice(0, 8)}…</span></>}
          </div>

          {/* Shimmer bar */}
          <div style={{ width: 160, height: 2, borderRadius: 2, background: "rgba(255,255,255,0.07)", overflow: "hidden" }}>
            <div className="shimmer-bar" style={{ height: "100%", background: "rgba(255,255,255,0.06)", borderRadius: 2 }} />
          </div>
        </div>
      )}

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
