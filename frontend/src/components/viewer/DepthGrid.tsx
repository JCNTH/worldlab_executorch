"use client";

/**
 * DepthGrid — subtle AR/VR-style perspective grid rendered with Three.js.
 *
 * Evokes the reference grid seen in spatial computing (Apple Vision Pro,
 * Meta Quest) and WorldLabs' own 3D world previews. Fades into the dark
 * background with gentle sway animation.
 *
 * Uses raw Three.js (no R3F) for minimal overhead — this is a purely
 * decorative ambient element that shares the page with LiquidGlassBlob's
 * R3F canvas without conflict.
 */

import { useEffect, useRef } from "react";
import * as THREE from "three";

interface Props {
  /** Whether the grid should be actively animating (sway + pulse). */
  active?: boolean;
  /** CSS opacity — allows parent to fade in/out. Default: 1 */
  opacity?: number;
}

export function DepthGrid({ active = true, opacity = 1 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const W = el.offsetWidth || 800;
    const H = el.offsetHeight || 600;

    // ── Scene setup ────────────────────────────────────────────────
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 100);
    camera.position.set(0, 3.2, 6);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%;pointer-events:none;";
    el.appendChild(renderer.domElement);

    // ── Grid lines ─────────────────────────────────────────────────
    // Major grid: 20×20, line spacing = 1 unit
    const GRID_SIZE = 20;
    const HALF = GRID_SIZE / 2;

    const majorPositions: number[] = [];
    const majorColors: number[] = [];

    for (let i = -HALF; i <= HALF; i++) {
      const isMajor5 = i % 5 === 0;
      const alpha = isMajor5 ? 0.12 : 0.04;
      const r = 0.3, g = 0.55, b = 1.0; // cyan-tinted

      // X-parallel lines
      majorPositions.push(-HALF, 0, i, HALF, 0, i);
      majorColors.push(r, g, b, alpha, r, g, b, alpha);

      // Z-parallel lines
      majorPositions.push(i, 0, -HALF, i, 0, HALF);
      majorColors.push(r, g, b, alpha, r, g, b, alpha);
    }

    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(majorPositions, 3));
    gridGeo.setAttribute("color", new THREE.Float32BufferAttribute(majorColors, 4));

    const gridMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const gridMesh = new THREE.LineSegments(gridGeo, gridMat);
    scene.add(gridMesh);

    // ── Center glow ring ───────────────────────────────────────────
    const ringGeo = new THREE.RingGeometry(1.8, 2.0, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.2, 0.6, 1.0),
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);

    // ── Center crosshair dot ───────────────────────────────────────
    const dotGeo = new THREE.CircleGeometry(0.06, 16);
    const dotMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.3, 0.85, 1.0),
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.02;
    scene.add(dot);

    // ── Radial fade — fog-like distance falloff ────────────────────
    scene.fog = new THREE.FogExp2(0x06091A, 0.08);

    // ── Resize ─────────────────────────────────────────────────────
    const onResize = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    // ── Animate ────────────────────────────────────────────────────
    let raf: number;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = performance.now() * 0.001;

      // Gentle camera sway
      camera.position.x = Math.sin(t * 0.15) * 0.6;
      camera.position.y = 3.2 + Math.sin(t * 0.2) * 0.15;
      camera.lookAt(0, 0, 0);

      // Ring pulse
      ringMat.opacity = 0.06 + Math.sin(t * 0.8) * 0.04;
      ring.scale.setScalar(1 + Math.sin(t * 0.5) * 0.04);

      // Dot pulse
      dotMat.opacity = 0.15 + Math.sin(t * 1.2) * 0.1;

      renderer.render(scene, camera);
    };
    animate();

    // ── Cleanup ────────────────────────────────────────────────────
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      gridGeo.dispose();
      gridMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      dotGeo.dispose();
      dotMat.dispose();
      if (el.contains(renderer.domElement)) {
        el.removeChild(renderer.domElement);
      }
    };
  }, [active]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "absolute",
        inset: 0,
        opacity,
        transition: "opacity 0.8s ease",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}
