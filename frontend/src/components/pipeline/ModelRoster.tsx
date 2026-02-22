"use client";

import React from "react";
import type { PipelineStep } from "@/lib/supabase";

// ── Design tokens ─────────────────────────────────────────────────────────────
const C = {
  bg:       "rgba(6,9,26,0.65)",
  border:   "rgba(255,255,255,0.08)",
  text:     "#E8EDF8",
  textSub:  "rgba(232,237,248,0.55)",
  textMuted:"rgba(232,237,248,0.28)",
  cyan:     "#4DD9FF",
  blue:     "#0082FB",
  amber:    "#FFB84D",
  green:    "#34D399",
} as const;

// ── Model definitions ─────────────────────────────────────────────────────────
const MODELS = [
  { id: "ssd",     name: "SSD-MobileNet",  size: "~10 MB",  color: "#FF6B6B", stepIds: ["detect"] },
  { id: "clip",    name: "CLIP ViT-B/32",  size: "~88 MB",  color: "#4DD9FF", stepIds: ["clip"] },
  { id: "sam2",    name: "SAM 2 Tiny",     size: "CoreML",  color: "#A78BFA", stepIds: ["sam2-encode", "sam2-decode"] },
  { id: "whisper", name: "Whisper Tiny",   size: "~40 MB",  color: "#34D399", stepIds: ["whisper"] },
  { id: "smollm2", name: "SmolLM2 135M",   size: "~258 MB", color: "#FFB84D", stepIds: ["prompt"] },
] as const;

interface Props {
  steps?: PipelineStep[];
  compact?: boolean;
}

export function ModelRoster({ steps, compact }: Props) {
  const stepMap = new Map(steps?.map(s => [s.id, s]) ?? []);

  return (
    <div style={{
      display: "flex",
      gap: compact ? 6 : 10,
      flexWrap: "wrap",
      alignItems: "center",
    }}>
      {MODELS.map(model => {
        const matchedSteps = model.stepIds
          .map(sid => stepMap.get(sid))
          .filter(Boolean) as PipelineStep[];
        const used = matchedSteps.length > 0 && matchedSteps.some(s => s.status === "done");
        const totalMs = matchedSteps.reduce((sum, s) => sum + (s.elapsed ?? 0), 0);

        return (
          <div
            key={model.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: compact ? 5 : 7,
              padding: compact ? "3px 8px" : "5px 10px",
              borderRadius: 7,
              background: used ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.02)",
              border: `1px solid ${used ? "rgba(255,255,255,0.10)" : C.border}`,
              opacity: used ? 1 : 0.45,
              transition: "opacity 0.2s, background 0.2s",
            }}
          >
            {/* Status dot */}
            <div style={{
              width: compact ? 5 : 7,
              height: compact ? 5 : 7,
              borderRadius: "50%",
              background: used ? model.color : C.textMuted,
              boxShadow: used ? `0 0 8px ${model.color}55` : "none",
              flexShrink: 0,
            }} />

            {/* Model info */}
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontSize: compact ? 9 : 10,
                fontWeight: 600,
                color: used ? C.text : C.textSub,
                letterSpacing: "0.02em",
                whiteSpace: "nowrap",
              }}>
                {model.name}
              </div>
              {!compact && (
                <div style={{
                  fontSize: 8,
                  color: C.textMuted,
                  fontFamily: "monospace",
                  letterSpacing: "0.03em",
                }}>
                  {model.size}
                  {used && totalMs > 0 && (
                    <span style={{ color: C.amber, marginLeft: 4 }}>
                      {totalMs < 1000 ? `${totalMs}ms` : `${(totalMs / 1000).toFixed(1)}s`}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
