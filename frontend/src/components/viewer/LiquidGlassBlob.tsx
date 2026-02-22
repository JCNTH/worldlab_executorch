"use client";

/**
 * LiquidGlassBlob — Apple Intelligence-style liquid glass orb.
 *
 * Idle (isAnimating=false): slow breathing, gentle rotation, minimal morph.
 * Active (isAnimating=true): fast morph, chromatic aberration, prismatic distortion.
 *
 * Built with R3F + Drei MeshTransmissionMaterial.
 * Adapted from Yumi dashboard to WorldGen's blue/cyan palette + dark background.
 */

import { useRef, useMemo, Suspense, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { MeshTransmissionMaterial, Environment } from "@react-three/drei";
import * as THREE from "three";

interface BlobMeshProps {
  isAnimating: boolean;
}

function BlobMesh({ isAnimating }: BlobMeshProps) {
  const meshRef = useRef<THREE.Mesh>(null);

  const geometry = useMemo(() => {
    const geo = new THREE.SphereGeometry(1.4, 64, 64);
    const pos = geo.attributes.position;
    geo.userData.originalPositions = new Float32Array(pos.array as Float32Array);
    return geo;
  }, []);

  useFrame((state) => {
    if (!meshRef.current) return;
    const mesh = meshRef.current;
    const t = state.clock.getElapsedTime();

    mesh.rotation.x = t * (isAnimating ? 0.18 : 0.05);
    mesh.rotation.y = t * (isAnimating ? 0.24 : 0.08);
    mesh.rotation.z = t * (isAnimating ? 0.10 : 0.03);

    const pos = mesh.geometry.attributes.position;
    const orig = mesh.geometry.userData.originalPositions as Float32Array;
    const morphAmt = isAnimating ? 0.18 : 0.06;
    const speed    = isAnimating ? 1.0  : 0.30;

    for (let i = 0; i < pos.count; i++) {
      const i3 = i * 3;
      const x = orig[i3], y = orig[i3 + 1], z = orig[i3 + 2];
      const len = Math.sqrt(x * x + y * y + z * z);
      const wave = Math.sin(x * 2.2 + t * speed) * Math.cos(y * 2.2 + t * speed * 0.8) * morphAmt;
      const s = 1 + wave;
      pos.setXYZ(i, (x / len) * s, (y / len) * s, (z / len) * s);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();

    const pulse = 1 + Math.sin(t * (isAnimating ? 1.4 : 0.5)) * (isAnimating ? 0.05 : 0.02);
    mesh.scale.setScalar(pulse);
  });

  return (
    <mesh ref={meshRef} geometry={geometry}>
      <MeshTransmissionMaterial
        backside
        backsideThickness={0.4}
        samples={4}
        resolution={256}
        transmission={0.92}
        roughness={0.04}
        thickness={2.2}
        ior={1.4}
        chromaticAberration={isAnimating ? 0.22 : 0.05}
        anisotropy={0.4}
        distortion={isAnimating ? 0.45 : 0.10}
        distortionScale={isAnimating ? 0.9 : 0.20}
        temporalDistortion={isAnimating ? 0.35 : 0.06}
        clearcoat={1}
        clearcoatRoughness={0}
        attenuationDistance={0.9}
        attenuationColor="#A0D4FF"
        color="#C8E8FF"
        envMapIntensity={3.5}
        metalness={0}
        reflectivity={1}
      />
    </mesh>
  );
}

function GradientEnvironment({ bright = false }: { bright?: boolean }) {
  const texture = useMemo(() => {
    if (typeof window === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    if (bright) {
      // Light environment for dark page backgrounds — glass refracts white/blue
      g.addColorStop(0,    "#F0F8FF");
      g.addColorStop(0.25, "#D4EEFF");
      g.addColorStop(0.5,  "#A0D4FF");
      g.addColorStop(0.75, "#60B4FF");
      g.addColorStop(1,    "#C8E8FF");
    } else {
      // Dark environment for the 3D viewer dark overlay
      g.addColorStop(0,    "#060D20");
      g.addColorStop(0.25, "#0A2040");
      g.addColorStop(0.5,  "#0A3870");
      g.addColorStop(0.75, "#0060B0");
      g.addColorStop(1,    "#0090D0");
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, [bright]);

  if (!texture) return null;

  return (
    <Environment resolution={256} background={false}>
      <mesh scale={100}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshBasicMaterial side={THREE.BackSide}>
          <primitive attach="map" object={texture} />
        </meshBasicMaterial>
      </mesh>
    </Environment>
  );
}

interface LiquidGlassBlobProps {
  isAnimating?: boolean;
  size?: number;
  brightEnv?: boolean;   // use light environment (for dark page backgrounds)
}

export function LiquidGlassBlob({ isAnimating = false, size = 220, brightEnv = false }: LiquidGlassBlobProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  if (!mounted) return <div style={{ width: size, height: size }} />;

  return (
    <div style={{ width: size, height: size }}>
      <Canvas
        camera={{ position: [0, 0, 5.5], fov: 28 }}
        gl={{
          alpha: true,
          antialias: true,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 2.0,
        }}
        dpr={[1, 2]}
        frameloop="always"
        style={{ background: "transparent" }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          gl.setClearAlpha(0);
        }}
      >
        <Suspense fallback={null}>
          <ambientLight intensity={1.2} color="#C8E8FF" />
          <directionalLight position={[5, 5, 5]}   intensity={5.0} color="#0082FB" />
          <directionalLight position={[-5, -3, -5]} intensity={4.0} color="#00C8FF" />
          <directionalLight position={[0, 10, -5]}  intensity={3.5} color="#E8F4FF" />
          <pointLight position={[ 4,  2,  4]} intensity={5.0} color="#4AB0FF" />
          <pointLight position={[-4, -2, -4]} intensity={4.5} color="#00A8FF" />
          <pointLight position={[ 0, -4,  2]} intensity={4.0} color="#0064FF" />
          <pointLight position={[ 2,  4, -2]} intensity={4.0} color="#40D0FF" />
          <pointLight position={[-2,  3,  3]} intensity={3.5} color="#A0E0FF" />
          <pointLight position={[ 3, -3, -2]} intensity={3.0} color="#0090D0" />
          <GradientEnvironment bright={brightEnv} />
          <BlobMesh isAnimating={isAnimating} />
        </Suspense>
      </Canvas>
    </div>
  );
}
