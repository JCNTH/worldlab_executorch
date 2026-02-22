"use client";

/**
 * PipelineCard — live visualization of the on-device ML pipeline.
 *
 * Shows source image with detection box overlay, cutout thumbnail,
 * step-by-step progress with model names and timings, CLIP analysis,
 * and the generated world prompt — all updating in real time via
 * Supabase Realtime.
 */

import { useState, useEffect, useRef } from "react";
import {
  GenerationJobRow,
  PipelineData,
  PipelineStep,
  fetchPipelineImageBlob,
} from "@/lib/supabase";

// ── Design tokens (matches dashboard) ────────────────────────────────────────
const C = {
  text:      "#E8EDF8",
  textSub:   "rgba(232,237,248,0.55)",
  textMuted: "rgba(232,237,248,0.28)",
  blue:      "#0082FB",
  cyan:      "#4DD9FF",
  green:     "#34D399",
  red:       "#F87171",
  border:    "rgba(255,255,255,0.08)",
  cardBg:    "rgba(8,12,30,0.85)",
} as const;

const STATUS_ICON: Record<string, string> = {
  done:    "✓",
  active:  "●",
  error:   "✕",
  skipped: "–",
  pending: "○",
};

const STATUS_COLOR: Record<string, string> = {
  done:    C.green,
  active:  C.cyan,
  error:   C.red,
  skipped: C.textMuted,
  pending: C.textMuted,
};

// ── Component ────────────────────────────────────────────────────────────────
interface PipelineCardProps {
  job: GenerationJobRow;
}

export function PipelineCard({ job }: PipelineCardProps) {
  const pipeline: PipelineData = job.pipeline ?? { steps: [] };
  const steps = pipeline.steps;
  const detections = pipeline.detections ?? [];
  const clip = pipeline.clip;
  const prompt = pipeline.prompt;
  const totalElapsed = pipeline.totalElapsed;

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [cutoutUrl, setCutoutUrl] = useState<string | null>(null);

  useEffect(() => {
    fetchPipelineImageBlob(job.source_image_path).then(url => { if (url) setSourceUrl(url); });
    fetchPipelineImageBlob(job.cutout_image_path).then(url => { if (url) setCutoutUrl(url); });
  }, [job.source_image_path, job.cutout_image_path]);

  // Track which steps have appeared for slide-in animation
  const [visibleSteps, setVisibleSteps] = useState<Set<string>>(new Set());
  const prevStepCountRef = useRef(0);

  useEffect(() => {
    const doneOrActive = steps.filter(s => s.status !== "pending");
    if (doneOrActive.length > prevStepCountRef.current) {
      const ids = new Set(doneOrActive.map(s => s.id));
      setVisibleSteps(ids);
      prevStepCountRef.current = doneOrActive.length;
    }
  }, [steps]);

  const isDone = job.status === "complete" || job.status === "failed";

  return (
    <div style={{
      background: C.cardBg,
      backdropFilter: "blur(24px)",
      WebkitBackdropFilter: "blur(24px)",
      border: `1px solid ${C.border}`,
      borderRadius: 16,
      padding: 20,
      width: 380,
      maxHeight: "80vh",
      overflowY: "auto",
      fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif',
      color: C.text,
    }}>
      {/* ── Header ── */}
      <div style={{
        display: "flex", alignItems: "center", gap: 8,
        marginBottom: 16,
      }}>
        <div style={{
          width: 6, height: 6, borderRadius: "50%",
          background: isDone
            ? (job.status === "complete" ? C.green : C.red)
            : C.cyan,
          animation: isDone ? "none" : "pipelinePulse 1.4s ease-in-out infinite",
        }} />
        <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "-0.01em" }}>
          On-Device Pipeline
        </span>
        <span style={{
          marginLeft: "auto", fontSize: 10, color: C.textMuted,
          fontVariantNumeric: "tabular-nums",
        }}>
          {pipeline.sceneMode ? "Scene Mode" : "Subject Mode"}
        </span>
      </div>

      {/* ── Source image + detection overlay ── */}
      {sourceUrl && (
        <div style={{
          position: "relative",
          borderRadius: 10,
          overflow: "hidden",
          marginBottom: 14,
          background: "rgba(255,255,255,0.03)",
        }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={sourceUrl}
            alt="Source"
            style={{
              width: "100%",
              display: "block",
              borderRadius: 10,
            }}
          />

          {/* Detection bounding boxes (SVG overlay with normalized coords) */}
          {detections.length > 0 && (
            <svg
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
              }}
            >
              {detections.map((d, i) => (
                <g key={i}>
                  <rect
                    x={d.bbox.x1}
                    y={d.bbox.y1}
                    width={d.bbox.x2 - d.bbox.x1}
                    height={d.bbox.y2 - d.bbox.y1}
                    fill="none"
                    stroke={C.cyan}
                    strokeWidth={0.003}
                    strokeDasharray="0.008 0.004"
                    rx={0.004}
                    opacity={0.85}
                  />
                  <rect
                    x={d.bbox.x1}
                    y={d.bbox.y1 - 0.025}
                    width={0.15}
                    height={0.025}
                    fill="rgba(0,200,255,0.75)"
                    rx={0.003}
                  />
                  <text
                    x={d.bbox.x1 + 0.006}
                    y={d.bbox.y1 - 0.007}
                    fill="#fff"
                    fontSize={0.016}
                    fontFamily="DM Sans, system-ui, sans-serif"
                    fontWeight={600}
                  >
                    {d.label} {Math.round(d.score * 100)}%
                  </text>
                </g>
              ))}
            </svg>
          )}

          {/* Cutout thumbnail overlay */}
          {cutoutUrl && (
            <div style={{
              position: "absolute",
              bottom: 8,
              right: 8,
              width: 64,
              height: 64,
              borderRadius: 8,
              overflow: "hidden",
              border: `1.5px solid rgba(0,200,255,0.4)`,
              background: "rgba(0,0,0,0.5)",
              backdropFilter: "blur(8px)",
            }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cutoutUrl}
                alt="Cutout"
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                }}
              />
              <div style={{
                position: "absolute",
                bottom: 2,
                left: 0,
                right: 0,
                textAlign: "center",
                fontSize: 7,
                fontWeight: 700,
                color: C.cyan,
                letterSpacing: "0.06em",
              }}>
                CUTOUT
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── CLIP analysis ── */}
      {clip && clip.confidence >= 0.15 && clip.sceneType !== "unknown" && (
        <div style={{
          background: "rgba(255,255,255,0.04)",
          borderRadius: 8,
          padding: "8px 10px",
          marginBottom: 12,
          border: `1px solid ${C.border}`,
        }}>
          <div style={{
            display: "flex", alignItems: "center", gap: 6,
            marginBottom: 4,
          }}>
            <span style={{ fontSize: 9, fontWeight: 700, color: C.cyan, letterSpacing: "0.06em" }}>
              CLIP
            </span>
            <span style={{ fontSize: 10, color: C.textSub }}>
              {clip.sceneType}
            </span>
            <span style={{
              marginLeft: "auto",
              fontSize: 9,
              color: C.textMuted,
              fontVariantNumeric: "tabular-nums",
            }}>
              {Math.round(clip.confidence * 100)}%
            </span>
          </div>
          {clip.visualContext && (
            <div style={{
              fontSize: 10,
              color: C.textMuted,
              lineHeight: 1.5,
              overflow: "hidden",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
            }}>
              {clip.visualContext}
            </div>
          )}
        </div>
      )}

      {/* ── Step timeline ── */}
      <div style={{ marginBottom: prompt ? 12 : 0 }}>
        {steps.map((step, idx) => {
          const isVisible = visibleSteps.has(step.id) || step.status !== "pending";
          return (
            <div
              key={step.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 0",
                borderBottom: idx < steps.length - 1
                  ? `1px solid rgba(255,255,255,0.04)`
                  : "none",
                opacity: isVisible ? 1 : 0.35,
                transform: isVisible ? "translateY(0)" : "translateY(4px)",
                transition: "opacity 0.3s ease, transform 0.3s ease",
              }}
            >
              {/* Status icon */}
              <span style={{
                width: 14,
                textAlign: "center",
                fontSize: 10,
                color: STATUS_COLOR[step.status] ?? C.textMuted,
                flexShrink: 0,
                animation: step.status === "active" ? "pipelinePulse 1.4s ease-in-out infinite" : "none",
              }}>
                {STATUS_ICON[step.status] ?? "○"}
              </span>

              {/* Model badge */}
              <span style={{
                fontSize: 9,
                fontWeight: 700,
                color: step.status === "done" || step.status === "active"
                  ? C.text
                  : C.textMuted,
                letterSpacing: "-0.01em",
                width: 52,
                flexShrink: 0,
              }}>
                {step.model}
              </span>

              {/* Label */}
              <span style={{
                fontSize: 11,
                color: step.status === "done" || step.status === "active"
                  ? C.textSub
                  : C.textMuted,
                flex: 1,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}>
                {step.label}
              </span>

              {/* Elapsed time */}
              <span style={{
                fontSize: 10,
                color: C.textMuted,
                fontVariantNumeric: "tabular-nums",
                flexShrink: 0,
                width: 44,
                textAlign: "right",
              }}>
                {step.elapsed != null
                  ? step.elapsed >= 1000
                    ? `${(step.elapsed / 1000).toFixed(1)}s`
                    : `${step.elapsed}ms`
                  : step.status === "active" ? "…" : ""}
              </span>
            </div>
          );
        })}

        {/* Total elapsed */}
        {totalElapsed != null && (
          <div style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 0 0",
            borderTop: `1px solid rgba(255,255,255,0.08)`,
            marginTop: 2,
          }}>
            <span style={{
              fontSize: 11,
              fontWeight: 600,
              color: C.textSub,
            }}>
              Total
            </span>
            <span style={{
              fontSize: 11,
              fontWeight: 600,
              color: C.cyan,
              fontVariantNumeric: "tabular-nums",
            }}>
              {(totalElapsed / 1000).toFixed(1)}s
            </span>
          </div>
        )}
      </div>

      {/* ── Generated prompt ── */}
      {prompt && (
        <div style={{
          background: "rgba(255,255,255,0.03)",
          borderRadius: 8,
          padding: "8px 10px",
          border: `1px solid ${C.border}`,
        }}>
          <div style={{
            fontSize: 9,
            fontWeight: 700,
            color: C.textMuted,
            letterSpacing: "0.06em",
            marginBottom: 4,
          }}>
            GENERATED PROMPT
          </div>
          <div style={{
            fontSize: 11,
            color: C.textSub,
            lineHeight: 1.55,
            fontStyle: "italic",
            overflow: "hidden",
            display: "-webkit-box",
            WebkitLineClamp: 4,
            WebkitBoxOrient: "vertical",
          }}>
            {prompt}
          </div>
        </div>
      )}

      {/* Animations */}
      <style>{`
        @keyframes pipelinePulse {
          0%, 100% { opacity: 0.5; }
          50%       { opacity: 1; }
        }
      `}</style>
    </div>
  );
}
