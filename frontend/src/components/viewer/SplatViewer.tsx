"use client";

/**
 * SplatViewer — renders a WorldLabs .spz Gaussian splat with full FPS navigation.
 *
 * Uses raw Three.js + SparkJS directly (no R3F), mirroring the official quickstart:
 * https://sparkjs.dev/docs/
 *
 * Controls (SparkControls):
 *   Click to lock pointer  →  mouse look
 *   WASD / arrows          →  move
 *   Scroll wheel           →  move forward / back
 *   Shift                  →  faster  |  Ctrl  →  slower
 *   Two-finger touch       →  mobile gestures
 */

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { SparkRenderer, SplatMesh, SparkControls } from "@sparkjsdev/spark";

interface Props {
  url: string;
  style?: React.CSSProperties;
}

export function SplatViewer({ url, style }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const W = container.offsetWidth  || 800;
    const H = container.offsetHeight || 600;

    // ── Three.js scene setup ────────────────────────────────────────────────
    const scene    = new THREE.Scene();
    const camera   = new THREE.PerspectiveCamera(60, W / H, 0.01, 1000);
    camera.position.set(0, 0, 3);

    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%;";
    container.appendChild(renderer.domElement);

    // ── SparkJS objects ─────────────────────────────────────────────────────
    // SparkRenderer hooks into the Three.js render pipeline for splat sorting
    const sparkRenderer = new SparkRenderer({ renderer });
    scene.add(sparkRenderer);

    // SplatMesh fetches and renders the .spz file.
    // WorldLabs uses Y-up with Z-forward, but Three.js uses Y-up with Z-back.
    // Flip 180° around the X axis to correct the upside-down orientation.
    const splatMesh = new SplatMesh({ url });
    splatMesh.rotation.x = Math.PI;
    scene.add(splatMesh);

    // SparkControls: WASD + mouse look + scroll + touch
    const controls = new SparkControls({ canvas: renderer.domElement });

    // ── Resize handler ──────────────────────────────────────────────────────
    const onResize = () => {
      const w = container.offsetWidth;
      const h = container.offsetHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    // ── Render loop ─────────────────────────────────────────────────────────
    let raf: number;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update(camera);
      renderer.render(scene, camera);
    };
    animate();

    // ── Cleanup ─────────────────────────────────────────────────────────────
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [url]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "absolute",
        inset: 0,
        background: "#080D18",
        cursor: "crosshair",
        ...style,
      }}
    />
  );
}
