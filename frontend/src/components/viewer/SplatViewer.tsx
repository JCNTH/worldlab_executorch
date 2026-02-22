"use client";

/**
 * SplatViewer — renders a WorldLabs .spz Gaussian splat with full FPS navigation.
 *
 * Uses raw Three.js + SparkJS directly (no R3F), mirroring the official quickstart:
 * https://sparkjs.dev/docs/
 *
 * Features:
 *   Splat reveal  — world materialises outward from center over ~2.2s on load
 *   Depth of field — focalDistance + apertureAngle via SparkRenderer
 *   Raycasting     — teleport (click-to-move) or measure (two-click distance)
 *
 * Controls (SparkControls):
 *   Click to lock pointer  →  mouse look
 *   WASD / arrows          →  move
 *   Scroll wheel           →  move forward / back
 *   Shift                  →  faster  |  Ctrl  →  slower
 *   Two-finger touch       →  mobile gestures
 */

import { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import {
  SparkRenderer, SplatMesh, SparkControls,
  SplatEdit, SplatEditSdf, SplatEditSdfType, SplatEditRgbaBlendMode,
} from "@sparkjsdev/spark";

export type ViewerMode = "explore" | "teleport" | "measure";

export interface DofSettings {
  focalDistance: number;  // metres
  aperture: number;       // radians, 0 = off
}

interface Props {
  url: string;
  style?: React.CSSProperties;
  /** Navigation / interaction mode. Default: "explore" */
  mode?: ViewerMode;
  /** Depth-of-field settings. Pass undefined or aperture=0 for sharp rendering. */
  dof?: DofSettings;
  /** Called with distance (metres) when measure mode completes two clicks */
  onMeasure?: (distanceM: number) => void;
}

// ── Reveal animation constants ─────────────────────────────────────────────
const REVEAL_DURATION = 2200;   // ms
const REVEAL_RADIUS   = 6;      // world-space units covering typical splat scene

export function SplatViewer({ url, style, mode = "explore", dof, onMeasure }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  // Measure-mode state lifted to React so the HUD re-renders on update
  const [measureDist, setMeasureDist] = useState<number | null>(null);
  const [measurePinA, setMeasurePinA] = useState<boolean>(false);  // true = waiting for B

  // Keep latest props accessible inside the imperative animation loop
  const modeRef     = useRef(mode);
  const dofRef      = useRef(dof);
  const onMeasureRef = useRef(onMeasure);
  modeRef.current     = mode;
  dofRef.current      = dof;
  onMeasureRef.current = onMeasure;

  // Reset measure state when mode changes away from "measure"
  useEffect(() => {
    if (mode !== "measure") {
      setMeasureDist(null);
      setMeasurePinA(false);
    }
  }, [mode]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const W = container.offsetWidth  || 800;
    const H = container.offsetHeight || 600;

    // ── Three.js scene ───────────────────────────────────────────────────────
    const scene  = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, W / H, 0.01, 1000);
    camera.position.set(0, 0, 3);

    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%;";
    container.appendChild(renderer.domElement);

    // ── SparkRenderer ────────────────────────────────────────────────────────
    const sparkRenderer = new SparkRenderer({ renderer });
    scene.add(sparkRenderer);

    // ── Feature 1: Splat reveal ──────────────────────────────────────────────
    // A SPHERE SDF with opacity=0 and MULTIPLY blend mode deletes every splat
    // inside it. We start with radius=REVEAL_RADIUS (whole scene hidden) and
    // shrink to 0 over REVEAL_DURATION ms, revealing the world from outside→in.
    let revealStart: number | null = null;

    const revealSdf = new SplatEditSdf({
      type:    SplatEditSdfType.SPHERE,
      opacity: 0,           // MULTIPLY × 0 = invisible inside sphere
      radius:  REVEAL_RADIUS,
    });
    const revealEdit = new SplatEdit({
      rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY,
      softEdge: 0.18,       // smooth falloff at sphere boundary
      sdfs: [revealSdf],
    });

    // ── SplatMesh ────────────────────────────────────────────────────────────
    // WorldLabs uses Y-up / Z-forward; Three.js uses Y-up / Z-back → flip 180° on X.
    // onLoad fires once the .spz is fully decoded — safe to start reveal there.
    const splatMesh = new SplatMesh({
      url,
      onLoad: () => { revealStart = performance.now(); },
    });
    splatMesh.rotation.x = Math.PI;
    splatMesh.add(revealEdit);
    scene.add(splatMesh);

    // ── Feature 2: SparkControls ─────────────────────────────────────────────
    const controls = new SparkControls({ canvas: renderer.domElement });

    // ── Feature 3: Raycasting ────────────────────────────────────────────────
    const raycaster     = new THREE.Raycaster();
    const teleportTarget = new THREE.Vector3();
    let   teleporting    = false;

    // Measure pins (world-space)
    let pinA: THREE.Vector3 | null = null;

    const onClick = (e: MouseEvent) => {
      if (modeRef.current === "explore") return;

      const rect = renderer.domElement.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width)  *  2 - 1,
          -((e.clientY - rect.top) / rect.height) *  2 + 1,
        ),
        camera,
      );

      // NOTE: raycast() is WASM synchronous — only call on click, never per-frame.
      const hits: { distance: number; point: THREE.Vector3; object: THREE.Object3D }[] = [];
      splatMesh.raycast(raycaster, hits);
      if (!hits.length) return;

      const worldHit = hits[0].point.clone();

      if (modeRef.current === "teleport") {
        // Move camera to ~0.5m above the hit point
        teleportTarget.copy(worldHit).add(new THREE.Vector3(0, 0.5, 0));
        teleporting = true;
      } else if (modeRef.current === "measure") {
        if (!pinA) {
          // First click — store pin A
          pinA = worldHit;
          setMeasurePinA(true);
          setMeasureDist(null);
        } else {
          // Second click — compute distance and report
          const dist = pinA.distanceTo(worldHit);
          setMeasureDist(dist);
          setMeasurePinA(false);
          onMeasureRef.current?.(dist);
          pinA = null;
        }
      }
    };

    renderer.domElement.addEventListener("click", onClick);

    // ── Resize handler ───────────────────────────────────────────────────────
    const onResize = () => {
      const w = container.offsetWidth;
      const h = container.offsetHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    // ── Render loop ──────────────────────────────────────────────────────────
    let raf: number;

    const animate = () => {
      raf = requestAnimationFrame(animate);

      // Reveal: shrink deletion sphere from REVEAL_RADIUS → 0 (ease-out cubic)
      if (revealStart !== null) {
        const t     = Math.min(1, (performance.now() - revealStart) / REVEAL_DURATION);
        const eased = 1 - Math.pow(1 - t, 3);
        revealSdf.radius = REVEAL_RADIUS * (1 - eased);
        if (t >= 1) {
          splatMesh.remove(revealEdit);
          revealStart = null;
        }
      }

      // Teleport: smooth camera lerp toward target
      if (teleporting) {
        camera.position.lerp(teleportTarget, 0.08);
        if (camera.position.distanceTo(teleportTarget) < 0.05) teleporting = false;
      }

      // Depth of field: forward current settings to SparkRenderer
      const d = dofRef.current;
      if (d) {
        sparkRenderer.focalDistance = d.focalDistance;
        sparkRenderer.apertureAngle = d.aperture;
      } else {
        sparkRenderer.apertureAngle = 0;
      }

      controls.update(camera);
      renderer.render(scene, camera);
    };
    animate();

    // ── Cleanup ──────────────────────────────────────────────────────────────
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("click", onClick);
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [url]); // only recreate scene when URL changes; mode/dof are read via refs

  // ── Cursor style ─────────────────────────────────────────────────────────
  const cursor =
    mode === "teleport" ? "crosshair" :
    mode === "measure"  ? "cell" :
    "crosshair";

  return (
    <div
      ref={containerRef}
      style={{
        position: "absolute",
        inset: 0,
        background: "#080D18",
        cursor,
        ...style,
      }}
    >
      {/* Measure HUD overlay */}
      {mode === "measure" && (
        <div style={{
          position: "absolute", bottom: 70, left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(6,9,26,0.80)",
          backdropFilter: "blur(12px)",
          border: "1px solid rgba(255,255,255,0.12)",
          borderRadius: 10, padding: "8px 18px",
          fontSize: 12, fontWeight: 500,
          color: "#E8EDF8",
          pointerEvents: "none",
          zIndex: 40,
          fontFamily: '"DM Sans", system-ui, sans-serif',
          display: "flex", alignItems: "center", gap: 8,
        }}>
          {measureDist !== null ? (
            <>
              <span style={{ color: "#4DD9FF", fontVariant: "tabular-nums" }}>
                {measureDist.toFixed(2)} m
              </span>
              <span style={{ color: "rgba(232,237,248,0.45)", fontSize: 10 }}>
                · click to measure again
              </span>
            </>
          ) : measurePinA ? (
            <span style={{ color: "rgba(232,237,248,0.65)" }}>
              Click second point to measure
            </span>
          ) : (
            <span style={{ color: "rgba(232,237,248,0.65)" }}>
              Click to place first point
            </span>
          )}
        </div>
      )}

      {/* Teleport hint */}
      {mode === "teleport" && (
        <div style={{
          position: "absolute", bottom: 70, left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(6,9,26,0.80)",
          backdropFilter: "blur(12px)",
          border: "1px solid rgba(255,255,255,0.12)",
          borderRadius: 10, padding: "7px 16px",
          fontSize: 11, color: "rgba(232,237,248,0.55)",
          pointerEvents: "none", zIndex: 40,
          fontFamily: '"DM Sans", system-ui, sans-serif',
        }}>
          Click anywhere to teleport
        </div>
      )}
    </div>
  );
}
