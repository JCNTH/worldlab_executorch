"use client";
import { useEffect, useRef } from "react";

const COUNT = 650;

// Same curl helpers as ParticleCanvas — kept inline to avoid shared module
function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix,        fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  return (
    hash(ix,   iy  ) * (1 - ux) * (1 - uy) +
    hash(ix+1, iy  ) *      ux  * (1 - uy) +
    hash(ix,   iy+1) * (1 - ux) *      uy  +
    hash(ix+1, iy+1) *      ux  *      uy
  );
}
function curl(nx: number, ny: number): [number, number] {
  const e  = 0.001;
  const vx =  vnoise(nx, ny + e) - vnoise(nx, ny - e);
  const vy = -(vnoise(nx + e, ny) - vnoise(nx - e, ny));
  return [vx / (2 * e), vy / (2 * e)];
}

type Particle = {
  x: number; y: number;
  life: number; max: number;
  hue: number;
};

interface Props {
  /** Total canvas size in px — orb should be centered inside */
  size?: number;
  /** Orb radius in px — particles are spawned in a ring around this */
  orbRadius?: number;
}

export function OrbHalo({ size = 340, orbRadius = 72 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cx = size / 2;
    const cy = size / 2;

    const spawn = (): Particle => {
      // Spawn on a ring between 1.0× and 2.2× orbRadius
      const angle = Math.random() * Math.PI * 2;
      const r     = orbRadius * (1.0 + Math.random() * 1.2);
      return {
        x:    cx + Math.cos(angle) * r,
        y:    cy + Math.sin(angle) * r,
        life: Math.floor(Math.random() * 120),
        max:  80 + Math.random() * 100,
        hue:  195 + Math.random() * 48,
      };
    };

    const ps: Particle[] = Array.from({ length: COUNT }, spawn);

    let t = 0;
    let raf: number;

    const draw = () => {
      ctx.clearRect(0, 0, size, size);
      ctx.globalCompositeOperation = "lighter";

      for (const p of ps) {
        const nx = (p.x / size) * 3.0;
        const ny = (p.y / size) * 3.0 + t * 0.12;

        const [cvx, cvy] = curl(nx, ny);

        // Gentle ring-attraction: keep particles orbiting at ~1.4× orbRadius
        const dx     = p.x - cx;
        const dy     = p.y - cy;
        const dist   = Math.sqrt(dx * dx + dy * dy) || 1;
        const target = orbRadius * 1.4;
        const pull   = (dist - target) * 0.004;

        p.x += cvx * 0.48 - (dx / dist) * pull;
        p.y += cvy * 0.48 - (dy / dist) * pull;
        p.life++;

        if (
          p.life > p.max ||
          p.x < 0 || p.x > size ||
          p.y < 0 || p.y > size
        ) {
          Object.assign(p, spawn());
        }

        const a = Math.sin((p.life / p.max) * Math.PI) * 0.28;

        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${p.hue}, 88%, 70%, ${a})`;
        ctx.fill();
      }

      t += 0.016;
      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => cancelAnimationFrame(raf);
  }, [size, orbRadius]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      style={{
        position: "absolute",
        top:  "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        width:  size,
        height: size,
        pointerEvents: "none",
      }}
    />
  );
}
