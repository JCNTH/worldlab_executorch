"use client";

import React, { useEffect, useState } from "react";
import { X, ChevronRight, Cpu, Smartphone } from "lucide-react";
import { fetchPipelineForWorld, fetchPipelineImageBlob } from "@/lib/supabase";
import type { GenerationJobRow } from "@/lib/supabase";
import { ModelRoster } from "./ModelRoster";
import { InferenceFlamechart } from "./InferenceFlamechart";

// ── Design tokens ─────────────────────────────────────────────────────────────
const C = {
  panelBg:  "rgba(6,9,26,0.94)",
  bg:       "#06091A",
  border:   "rgba(255,255,255,0.08)",
  text:     "#E8EDF8",
  textSub:  "rgba(232,237,248,0.55)",
  textMuted:"rgba(232,237,248,0.28)",
  cyan:     "#4DD9FF",
  blue:     "#0082FB",
  amber:    "#FFB84D",
  green:    "#34D399",
} as const;

interface Props {
  worldId: number;
  worldName: string;
  open: boolean;
  onClose: () => void;
}

export function JourneyPanel({ worldId, worldName, open, onClose }: Props) {
  const [job, setJob] = useState<GenerationJobRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [cutoutUrl, setCutoutUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchPipelineForWorld(worldId).then(j => {
      setJob(j);
      setLoading(false);
      if (j?.source_image_path) fetchPipelineImageBlob(j.source_image_path).then(url => { if (url) setSourceUrl(url); });
      if (j?.cutout_image_path) fetchPipelineImageBlob(j.cutout_image_path).then(url => { if (url) setCutoutUrl(url); });
    });
  }, [worldId, open]);

  const pipeline = job?.pipeline;
  const detections = pipeline?.detections ?? [];
  const clip = pipeline?.clip;
  const prompt = pipeline?.prompt;
  const steps = pipeline?.steps ?? [];
  const totalElapsed = pipeline?.totalElapsed;

  return (
    <>
      {/* Backdrop */}
      {open && (
        <div
          onClick={onClose}
          style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.5)",
            zIndex: 98,
            transition: "opacity 0.3s",
          }}
        />
      )}

      {/* Panel */}
      <div style={{
        position: "fixed",
        top: 0,
        left: open ? 0 : -420,
        width: 400,
        height: "100vh",
        background: C.panelBg,
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        borderRight: `1px solid ${C.border}`,
        zIndex: 99,
        transition: "left 0.35s cubic-bezier(0.4, 0, 0.2, 1)",
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
        overflowX: "hidden",
        boxShadow: open ? "8px 0 40px rgba(0,0,0,0.5)" : "none",
      }}>

        {/* Header */}
        <div style={{
          padding: "16px 20px",
          borderBottom: `1px solid ${C.border}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexShrink: 0,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 7,
              background: "linear-gradient(135deg, rgba(0,130,251,0.25) 0%, rgba(77,217,255,0.15) 100%)",
              border: `1px solid rgba(0,130,251,0.3)`,
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <Smartphone style={{ width: 13, height: 13, color: C.cyan }} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: C.text, letterSpacing: "-0.01em" }}>
                On-Device Pipeline
              </div>
              <div style={{ fontSize: 9, color: C.textMuted, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                Powered by ExecuTorch
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: 7,
              background: "rgba(255,255,255,0.06)",
              border: `1px solid ${C.border}`,
              color: C.textSub, cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <X style={{ width: 13, height: 13 }} />
          </button>
        </div>

        {/* Loading state */}
        {loading && (
          <div style={{
            flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
            color: C.textMuted, fontSize: 12,
          }}>
            Loading pipeline data…
          </div>
        )}

        {/* No pipeline data */}
        {!loading && !job && (
          <div style={{
            flex: 1, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center",
            gap: 8, padding: 32,
          }}>
            <Cpu style={{ width: 24, height: 24, color: C.textMuted }} />
            <div style={{ fontSize: 12, color: C.textSub, textAlign: "center" }}>
              This world was created from the web dashboard — no on-device pipeline data available.
            </div>
          </div>
        )}

        {/* Pipeline content */}
        {!loading && job && (
          <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 20 }}>

            {/* World name */}
            <div style={{ fontSize: 11, color: C.textSub, fontWeight: 500 }}>
              {worldName}
            </div>

            {/* ── Source → Cutout transformation ── */}
            {(sourceUrl || cutoutUrl) && (
              <div>
                <div style={{
                  fontSize: 8, color: C.textMuted, letterSpacing: "0.08em",
                  textTransform: "uppercase", fontWeight: 700, marginBottom: 8,
                }}>
                  Transformation
                </div>
                <div style={{
                  display: "flex", alignItems: "center", gap: 10,
                }}>
                  {/* Source image with detection overlay */}
                  {sourceUrl && (
                    <div style={{ position: "relative", flex: 1 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={sourceUrl}
                        alt="Source"
                        style={{
                          width: "100%", aspectRatio: "1", objectFit: "cover",
                          borderRadius: 10,
                          border: `1px solid ${C.border}`,
                        }}
                      />
                      {/* Detection overlay */}
                      {detections.length > 0 && (
                        <svg
                          viewBox="0 0 1 1"
                          preserveAspectRatio="none"
                          style={{
                            position: "absolute", inset: 0,
                            width: "100%", height: "100%",
                            borderRadius: 10,
                          }}
                        >
                          {detections.map((d, i) => (
                            <React.Fragment key={i}>
                              <rect
                                x={d.bbox.x1} y={d.bbox.y1}
                                width={d.bbox.x2 - d.bbox.x1}
                                height={d.bbox.y2 - d.bbox.y1}
                                fill="none"
                                stroke="#4DD9FF"
                                strokeWidth={0.003}
                                strokeDasharray="0.008 0.004"
                                rx={0.005}
                              />
                              <text
                                x={d.bbox.x1 + 0.004}
                                y={d.bbox.y1 - 0.006}
                                fill="#4DD9FF"
                                fontSize={0.022}
                                fontFamily="monospace"
                                fontWeight="700"
                              >
                                {d.label} {Math.round(d.score * 100)}%
                              </text>
                            </React.Fragment>
                          ))}
                        </svg>
                      )}
                      <div style={{
                        position: "absolute", bottom: 4, left: 4,
                        fontSize: 7, fontWeight: 700, color: "rgba(255,255,255,0.7)",
                        background: "rgba(0,0,0,0.5)", padding: "2px 5px",
                        borderRadius: 4, letterSpacing: "0.06em", textTransform: "uppercase",
                      }}>
                        Source
                      </div>
                    </div>
                  )}

                  {/* Arrow */}
                  {sourceUrl && cutoutUrl && (
                    <ChevronRight style={{
                      width: 16, height: 16, color: C.textMuted,
                      flexShrink: 0,
                    }} />
                  )}

                  {/* Cutout */}
                  {cutoutUrl && (
                    <div style={{ position: "relative", flex: 1 }}>
                      {/* Checkerboard bg for transparency */}
                      <div style={{
                        width: "100%", aspectRatio: "1",
                        borderRadius: 10,
                        border: `1px solid ${C.border}`,
                        overflow: "hidden",
                        background: `
                          linear-gradient(45deg, rgba(255,255,255,0.03) 25%, transparent 25%),
                          linear-gradient(-45deg, rgba(255,255,255,0.03) 25%, transparent 25%),
                          linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.03) 75%),
                          linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.03) 75%)
                        `,
                        backgroundSize: "12px 12px",
                        backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0px",
                      }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cutoutUrl}
                          alt="Cutout"
                          style={{
                            width: "100%", height: "100%", objectFit: "cover",
                          }}
                        />
                      </div>
                      <div style={{
                        position: "absolute", bottom: 4, left: 4,
                        fontSize: 7, fontWeight: 700, color: C.cyan,
                        background: "rgba(0,0,0,0.5)", padding: "2px 5px",
                        borderRadius: 4, letterSpacing: "0.06em", textTransform: "uppercase",
                      }}>
                        SAM 2 Cutout
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── CLIP Scene Analysis ── */}
            {clip && clip.confidence >= 0.15 && clip.sceneType !== "unknown" && (
              <div>
                <div style={{
                  fontSize: 8, color: C.textMuted, letterSpacing: "0.08em",
                  textTransform: "uppercase", fontWeight: 700, marginBottom: 8,
                }}>
                  CLIP Scene Analysis
                </div>
                <div style={{
                  padding: "10px 12px",
                  borderRadius: 9,
                  background: "rgba(77,217,255,0.06)",
                  border: "1px solid rgba(77,217,255,0.12)",
                }}>
                  <div style={{
                    display: "flex", alignItems: "center", gap: 8,
                    marginBottom: 6,
                  }}>
                    <span style={{
                      fontSize: 11, fontWeight: 600, color: C.cyan,
                      textTransform: "capitalize",
                    }}>
                      {clip.sceneType}
                    </span>
                    <span style={{
                      fontSize: 9, fontFamily: "monospace",
                      color: C.amber,
                      padding: "1px 5px",
                      background: "rgba(255,184,77,0.12)",
                      borderRadius: 4,
                    }}>
                      {Math.round(clip.confidence * 100)}%
                    </span>
                  </div>
                  <div style={{
                    fontSize: 10, color: C.textSub,
                    lineHeight: 1.5,
                  }}>
                    {clip.visualContext}
                  </div>
                </div>
              </div>
            )}

            {/* ── Generated Prompt ── */}
            {prompt && (
              <div>
                <div style={{
                  fontSize: 8, color: C.textMuted, letterSpacing: "0.08em",
                  textTransform: "uppercase", fontWeight: 700, marginBottom: 8,
                }}>
                  SmolLM2 Generated Prompt
                </div>
                <div style={{
                  padding: "10px 12px",
                  borderRadius: 9,
                  background: "rgba(255,184,77,0.06)",
                  border: "1px solid rgba(255,184,77,0.12)",
                  fontSize: 11, fontStyle: "italic",
                  color: C.textSub,
                  lineHeight: 1.6,
                }}>
                  &ldquo;{prompt}&rdquo;
                </div>
              </div>
            )}

            {/* ── Inference Flamechart ── */}
            {steps.length > 0 && (
              <div>
                <div style={{
                  fontSize: 8, color: C.textMuted, letterSpacing: "0.08em",
                  textTransform: "uppercase", fontWeight: 700, marginBottom: 8,
                }}>
                  Inference Timeline
                </div>
                <InferenceFlamechart steps={steps} totalElapsed={totalElapsed} />
              </div>
            )}

            {/* ── Model Roster ── */}
            <div>
              <div style={{
                fontSize: 8, color: C.textMuted, letterSpacing: "0.08em",
                textTransform: "uppercase", fontWeight: 700, marginBottom: 8,
              }}>
                ExecuTorch Models
              </div>
              <ModelRoster steps={steps} />
            </div>

            {/* ── Pipeline metadata ── */}
            <div style={{
              padding: "10px 12px",
              borderRadius: 9,
              background: "rgba(255,255,255,0.03)",
              border: `1px solid ${C.border}`,
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
            }}>
              {pipeline?.sceneMode !== undefined && (
                <div>
                  <div style={{ fontSize: 7, color: C.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                    Mode
                  </div>
                  <div style={{ fontSize: 10, color: C.text, fontWeight: 500 }}>
                    {pipeline.sceneMode ? "Scene" : "Subject"}
                  </div>
                </div>
              )}
              {job.pipeline_started_at && (
                <div>
                  <div style={{ fontSize: 7, color: C.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                    Started
                  </div>
                  <div style={{ fontSize: 10, color: C.text, fontFamily: "monospace" }}>
                    {new Date(job.pipeline_started_at).toLocaleTimeString()}
                  </div>
                </div>
              )}
              {totalElapsed !== undefined && (
                <div>
                  <div style={{ fontSize: 7, color: C.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                    Total Pipeline
                  </div>
                  <div style={{ fontSize: 10, color: C.amber, fontFamily: "monospace", fontWeight: 700 }}>
                    {totalElapsed < 1000 ? `${totalElapsed}ms` : `${(totalElapsed / 1000).toFixed(1)}s`}
                  </div>
                </div>
              )}
              <div>
                <div style={{ fontSize: 7, color: C.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  Runtime
                </div>
                <div style={{ fontSize: 10, color: C.cyan, fontWeight: 500 }}>
                  On-Device (iPhone)
                </div>
              </div>
            </div>

          </div>
        )}
      </div>
    </>
  );
}
