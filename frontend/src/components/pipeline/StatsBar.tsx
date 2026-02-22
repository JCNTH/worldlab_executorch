"use client";

import React, { useEffect, useState } from "react";
import { fetchAllPipelineJobs } from "@/lib/supabase";
import type { GenerationJobRow } from "@/lib/supabase";

const C = {
  border:   "rgba(255,255,255,0.06)",
  text:     "#E8EDF8",
  textSub:  "rgba(232,237,248,0.55)",
  textMuted:"rgba(232,237,248,0.22)",
  cyan:     "#4DD9FF",
  amber:    "#FFB84D",
  green:    "#34D399",
} as const;

interface Props {
  totalWorlds: number;
}

export function StatsBar({ totalWorlds }: Props) {
  const [jobs, setJobs] = useState<GenerationJobRow[]>([]);

  useEffect(() => {
    fetchAllPipelineJobs().then(setJobs);
  }, []);

  const onDeviceCount = jobs.filter(j => j.status === "complete" && j.world_id).length;
  const completedJobs = jobs.filter(j => j.pipeline?.totalElapsed && j.pipeline.totalElapsed > 0);
  const avgPipelineMs = completedJobs.length > 0
    ? Math.round(completedJobs.reduce((sum, j) => sum + (j.pipeline?.totalElapsed ?? 0), 0) / completedJobs.length)
    : 0;
  const modelCount = 5; // SSD + CLIP + SAM2 + Whisper + SmolLM2

  if (totalWorlds === 0 && jobs.length === 0) return null;

  const stats = [
    { label: "Worlds", value: String(totalWorlds), color: C.text },
    ...(onDeviceCount > 0 ? [{ label: "On-Device", value: String(onDeviceCount), color: C.cyan }] : []),
    ...(avgPipelineMs > 0 ? [{ label: "Avg Pipeline", value: avgPipelineMs < 1000 ? `${avgPipelineMs}ms` : `${(avgPipelineMs / 1000).toFixed(1)}s`, color: C.amber }] : []),
    { label: "ExecuTorch Models", value: String(modelCount), color: C.green },
  ];

  return (
    <div style={{
      position: "absolute",
      top: 12,
      left: "50%",
      transform: "translateX(-50%)",
      display: "flex",
      alignItems: "center",
      gap: 2,
      zIndex: 15,
      padding: "4px 6px",
      borderRadius: 10,
      background: "rgba(6,9,26,0.72)",
      backdropFilter: "blur(12px)",
      WebkitBackdropFilter: "blur(12px)",
      border: `1px solid ${C.border}`,
    }}>
      {stats.map((s, i) => (
        <React.Fragment key={s.label}>
          {i > 0 && (
            <div style={{
              width: 1, height: 14,
              background: "rgba(255,255,255,0.08)",
              margin: "0 4px",
            }} />
          )}
          <div style={{
            display: "flex",
            alignItems: "baseline",
            gap: 4,
            padding: "2px 8px",
          }}>
            <span style={{
              fontSize: 11,
              fontWeight: 700,
              fontFamily: "monospace",
              color: s.color,
              letterSpacing: "-0.01em",
            }}>
              {s.value}
            </span>
            <span style={{
              fontSize: 8,
              color: C.textMuted,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              fontWeight: 600,
            }}>
              {s.label}
            </span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}
