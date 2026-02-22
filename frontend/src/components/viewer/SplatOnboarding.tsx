"use client";

import React, { useState, useEffect, useCallback } from "react";

const C = {
  text:     "#E8EDF8",
  textSub:  "rgba(232,237,248,0.55)",
  textMuted:"rgba(232,237,248,0.28)",
  cyan:     "#4DD9FF",
  blue:     "#0082FB",
  border:   "rgba(255,255,255,0.10)",
} as const;

const STORAGE_KEY = "worldgen_splat_onboarded";

interface KeyHintProps {
  keys: string[];
  label: string;
  delay: number;
}

function KeyHint({ keys, label, delay }: KeyHintProps) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 8,
      animation: "onboardSlide 0.4s ease-out both",
      animationDelay: `${delay}ms`,
    }}>
      <div style={{ display: "flex", gap: 3 }}>
        {keys.map(k => (
          <div key={k} style={{
            minWidth: 24, height: 24,
            borderRadius: 5,
            background: "rgba(255,255,255,0.08)",
            border: `1px solid ${C.border}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 9, fontWeight: 700, color: C.cyan,
            fontFamily: "monospace",
            letterSpacing: "0.02em",
            padding: "0 5px",
          }}>
            {k}
          </div>
        ))}
      </div>
      <span style={{ fontSize: 11, color: C.textSub }}>{label}</span>
    </div>
  );
}

export function SplatOnboarding() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (typeof window !== "undefined" && !localStorage.getItem(STORAGE_KEY)) {
        setVisible(true);
        const timer = setTimeout(() => {
          setVisible(false);
          localStorage.setItem(STORAGE_KEY, "1");
        }, 8000);
        return () => clearTimeout(timer);
      }
    } catch { /* localStorage blocked */ }
  }, []);

  const dismiss = useCallback(() => {
    setVisible(false);
    try { localStorage.setItem(STORAGE_KEY, "1"); } catch { /* */ }
  }, []);

  if (!visible) return null;

  return (
    <>
      <div
        onClick={dismiss}
        style={{
          position: "absolute",
          top: "50%", left: "50%",
          transform: "translate(-50%, -50%)",
          zIndex: 50,
          padding: "20px 28px",
          borderRadius: 16,
          background: "rgba(6,9,26,0.88)",
          backdropFilter: "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
          border: `1px solid ${C.border}`,
          boxShadow: "0 12px 48px rgba(0,0,0,0.6)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          cursor: "pointer",
          animation: "onboardFadeIn 0.5s ease-out",
        }}
      >
        <div style={{
          fontSize: 12, fontWeight: 700, color: C.text,
          letterSpacing: "-0.01em",
          marginBottom: 2,
        }}>
          Navigate Your World
        </div>

        <KeyHint keys={["W", "A", "S", "D"]} label="Move around" delay={100} />
        <KeyHint keys={["Mouse"]}             label="Look around (click first)" delay={200} />
        <KeyHint keys={["Scroll"]}            label="Move forward / back" delay={300} />
        <KeyHint keys={["Shift"]}             label="Move faster" delay={400} />

        <div style={{
          marginTop: 4, paddingTop: 8,
          borderTop: `1px solid rgba(255,255,255,0.06)`,
          display: "flex", alignItems: "center", gap: 6,
        }}>
          <div style={{
            width: 6, height: 6, borderRadius: "50%",
            background: C.cyan,
            animation: "onboardPulse 1.5s ease-in-out infinite",
          }} />
          <span style={{ fontSize: 9, color: C.textMuted }}>
            Click anywhere to dismiss
          </span>
        </div>
      </div>

      <style>{`
        @keyframes onboardFadeIn {
          from { opacity: 0; transform: translate(-50%, -48%); }
          to   { opacity: 1; transform: translate(-50%, -50%); }
        }
        @keyframes onboardSlide {
          from { opacity: 0; transform: translateX(-8px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes onboardPulse {
          0%, 100% { opacity: 0.5; }
          50%      { opacity: 1; }
        }
      `}</style>
    </>
  );
}
