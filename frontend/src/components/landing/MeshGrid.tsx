"use client";

import { useEffect, useRef } from "react";

/**
 * Perspective wireframe grid — the classic "receding into the horizon" 3D floor.
 * Drawn entirely in Canvas2D with no dependencies.
 * Slowly scrolls forward to create the illusion of depth and motion.
 */
export function MeshGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef   = useRef<number>(0);
  const tRef      = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width  = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const horizon = h * 0.52;      // horizon line — slightly below center
      const vanishX = w * 0.5;       // vanishing point X
      const cols    = 18;            // vertical lines
      const rows    = 14;            // horizontal lines
      const spread  = w * 1.8;       // how wide the grid is at the bottom

      // Scroll: rows appear to fly toward the viewer
      const scroll = (tRef.current * 0.4) % (h / rows);

      const lineColor = (alpha: number) =>
        `rgba(0, 160, 255, ${alpha})`;

      // ── Vertical lines (converge to vanishing point) ─────────────────────
      for (let i = 0; i <= cols; i++) {
        const t  = i / cols;
        const bx = vanishX + (t - 0.5) * spread; // bottom X
        const dist = Math.abs(t - 0.5);
        const alpha = 0.06 + 0.08 * (1 - dist * 1.6); // fade toward edges

        ctx.beginPath();
        ctx.moveTo(vanishX, horizon);
        ctx.lineTo(bx, h + 40);
        ctx.strokeStyle = lineColor(alpha);
        ctx.lineWidth   = 0.8;
        ctx.stroke();
      }

      // ── Horizontal lines (depth-spaced for perspective) ──────────────────
      for (let i = 0; i <= rows; i++) {
        // Use exponential depth spacing so lines bunch near horizon
        const rawT  = (i / rows + scroll / h) % 1;
        const depth = rawT * rawT;           // perspective compression
        const y     = horizon + depth * (h + 40 - horizon);
        if (y < horizon) continue;

        // At this depth, X spans proportionally to the vertical lines
        const depthFrac = (y - horizon) / (h - horizon + 40);
        const xLeft  = vanishX - (spread * 0.5) * depthFrac;
        const xRight = vanishX + (spread * 0.5) * depthFrac;

        // Fade: strong near bottom, invisible near horizon
        const alpha = 0.03 + 0.10 * depthFrac;

        ctx.beginPath();
        ctx.moveTo(xLeft, y);
        ctx.lineTo(xRight, y);
        ctx.strokeStyle = lineColor(alpha);
        ctx.lineWidth   = 0.8;
        ctx.stroke();
      }

      // ── Horizon glow ─────────────────────────────────────────────────────
      const grad = ctx.createLinearGradient(0, horizon - 60, 0, horizon + 40);
      grad.addColorStop(0,   "rgba(0,130,251,0)");
      grad.addColorStop(0.5, "rgba(0,130,251,0.06)");
      grad.addColorStop(1,   "rgba(0,130,251,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, horizon - 60, w, 100);

      tRef.current++;
      animRef.current = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animRef.current);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
        opacity: 0.9,
      }}
      aria-hidden
    />
  );
}
