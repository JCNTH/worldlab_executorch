"use client";

import React from "react";
import type { PipelineStep } from "@/lib/supabase";

const C = {
  text:     "#E8EDF8",
  textSub:  "rgba(232,237,248,0.55)",
  textMuted:"rgba(232,237,248,0.28)",
  amber:    "#FFB84D",
  border:   "rgba(255,255,255,0.06)",
} as const;

// Step colors — match ModelRoster colors for consistency
const STEP_COLORS: Record<string, string> = {
  "detect":      "#FF6B6B",
  "clip":        "#4DD9FF",
  "sam2-encode": "#A78BFA",
  "sam2-decode": "#C4A6FF",
  "prompt":      "#FFB84D",
  "upload":      "#60B4FF",
  "generate":    "#34D399",
  "whisper":     "#34D399",
};

interface Props {
  steps: PipelineStep[];
  totalElapsed?: number;
}

export function InferenceFlamechart({ steps, totalElapsed }: Props) {
  const doneSteps = steps.filter(s => s.status === "done" && (s.elapsed ?? 0) > 0);
  if (doneSteps.length === 0) return null;

  const maxElapsed = Math.max(...doneSteps.map(s => s.elapsed ?? 0));
  const total = totalElapsed ?? doneSteps.reduce((sum, s) => sum + (s.elapsed ?? 0), 0);

  // Build cumulative offsets for stacked timeline
  let cumulativeMs = 0;
  const bars = doneSteps.map(s => {
    const start = cumulativeMs;
    const duration = s.elapsed ?? 0;
    cumulativeMs += duration;
    return { ...s, start, duration };
  });

  return (
    <div style={{ width: "100%" }}>
      {/* Stacked timeline bar */}
      <div style={{
        position: "relative",
        height: 22,
        borderRadius: 5,
        overflow: "hidden",
        background: "rgba(255,255,255,0.03)",
        border: `1px solid ${C.border}`,
        marginBottom: 8,
      }}>
        {bars.map(bar => {
          const leftPct  = (bar.start / cumulativeMs) * 100;
          const widthPct = (bar.duration / cumulativeMs) * 100;
          const color = STEP_COLORS[bar.id] ?? "#60B4FF";
          return (
            <div
              key={bar.id}
              title={`${bar.model}: ${bar.duration}ms`}
              style={{
                position: "absolute",
                left: `${leftPct}%`,
                width: `${Math.max(widthPct, 1)}%`,
                top: 0,
                bottom: 0,
                background: `linear-gradient(180deg, ${color}CC 0%, ${color}88 100%)`,
                borderRight: "1px solid rgba(6,9,26,0.5)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              {widthPct > 8 && (
                <span style={{
                  fontSize: 7,
                  fontWeight: 600,
                  color: "rgba(0,0,0,0.7)",
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                }}>
                  {bar.model}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Individual step rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {bars.map(bar => {
          const color = STEP_COLORS[bar.id] ?? "#60B4FF";
          const pct = maxElapsed > 0 ? (bar.duration / maxElapsed) * 100 : 0;
          return (
            <div key={bar.id} style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}>
              {/* Model label */}
              <div style={{
                width: 64,
                fontSize: 8,
                fontFamily: "monospace",
                color: C.textSub,
                textAlign: "right",
                flexShrink: 0,
                letterSpacing: "0.02em",
              }}>
                {bar.model}
              </div>

              {/* Bar */}
              <div style={{
                flex: 1,
                height: 10,
                borderRadius: 3,
                background: "rgba(255,255,255,0.03)",
                overflow: "hidden",
                position: "relative",
              }}>
                <div style={{
                  width: `${Math.max(pct, 2)}%`,
                  height: "100%",
                  borderRadius: 3,
                  background: `linear-gradient(90deg, ${color}AA 0%, ${color}66 100%)`,
                  transition: "width 0.6s ease-out",
                }} />
              </div>

              {/* Time */}
              <div style={{
                width: 48,
                fontSize: 8,
                fontFamily: "monospace",
                color: C.amber,
                textAlign: "right",
                flexShrink: 0,
              }}>
                {bar.duration < 1000 ? `${bar.duration}ms` : `${(bar.duration / 1000).toFixed(1)}s`}
              </div>
            </div>
          );
        })}
      </div>

      {/* Total */}
      <div style={{
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        gap: 6,
        marginTop: 6,
        paddingTop: 6,
        borderTop: `1px solid ${C.border}`,
      }}>
        <span style={{ fontSize: 8, color: C.textMuted, letterSpacing: "0.04em", textTransform: "uppercase" }}>
          Total on-device
        </span>
        <span style={{
          fontSize: 10,
          fontFamily: "monospace",
          fontWeight: 700,
          color: C.amber,
        }}>
          {total < 1000 ? `${total}ms` : `${(total / 1000).toFixed(1)}s`}
        </span>
      </div>
    </div>
  );
}
