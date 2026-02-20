"use client";

import { useRouter } from "next/navigation";
import { ParticleCanvas } from "@/components/landing/ParticleCanvas";
import { GenerateCard }   from "@/components/landing/GenerateCard";

export default function Home() {
  const router = useRouter();

  return (
    <div style={{
      minHeight: "100vh",
      background: "radial-gradient(ellipse 140% 100% at 50% 100%, #030E24 0%, #020912 55%, #01060E 100%)",
      color: "#E8EDF8",
      fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif',
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      position: "relative",
      overflow: "hidden",
      padding: "40px 20px",
    }}>

      <ParticleCanvas />

      {/* Bottom blue atmosphere */}
      <div style={{
        position: "fixed", inset: 0,
        background: "linear-gradient(to top, rgba(0,80,200,0.14) 0%, transparent 50%)",
        pointerEvents: "none", zIndex: 0,
      }} />

      {/* Top darkening vignette */}
      <div style={{
        position: "fixed", inset: 0,
        background: "linear-gradient(to bottom, rgba(1,6,14,0.55) 0%, transparent 30%)",
        pointerEvents: "none", zIndex: 0,
      }} />

      {/* Centered halo */}
      <div style={{
        position: "fixed",
        top: "50%", left: "50%",
        transform: "translate(-50%, -50%)",
        width: 900, height: 900,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(0,130,251,0.12) 0%, rgba(0,90,200,0.04) 40%, transparent 70%)",
        pointerEvents: "none", zIndex: 0,
      }} />

      {/* Content */}
      <div style={{
        position: "relative",
        zIndex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
        maxWidth: 520,
        animation: "floatY 6s ease-in-out infinite",
      }}>

        {/* Wordmark */}
        <div style={{ textAlign: "center", marginBottom: 36 }}>
          <h1 style={{
            fontSize: 52,
            fontWeight: 700,
            letterSpacing: "-0.045em",
            lineHeight: 1.03,
            margin: 0,
            background: "linear-gradient(135deg, #E8EDF8 30%, #4AB0FF 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            backgroundClip: "text",
          }}>
            WorldGen
          </h1>
          <p style={{
            fontSize: 14,
            color: "rgba(160,200,255,0.50)",
            marginTop: 14,
            lineHeight: 1.65,
            fontWeight: 400,
            letterSpacing: "-0.005em",
          }}>
            Upload a photo or describe a scene to generate an explorable 3D world.
          </p>
        </div>

        <GenerateCard onSuccess={id => router.push(`/dashboard?id=${id}`)} />

        {/* Dashboard shortcut */}
        <button
          onClick={() => router.push("/dashboard")}
          style={{
            marginTop: 20,
            background: "none",
            border: "1px solid rgba(0,130,251,0.25)",
            borderRadius: 10,
            padding: "9px 22px",
            color: "rgba(160,200,255,0.65)",
            fontSize: 13,
            fontFamily: "inherit",
            fontWeight: 500,
            letterSpacing: "-0.01em",
            cursor: "pointer",
            transition: "border-color 0.18s, color 0.18s, background 0.18s",
          }}
          onMouseEnter={e => {
            (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(0,130,251,0.55)";
            (e.currentTarget as HTMLButtonElement).style.color = "#A0C8FF";
            (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,130,251,0.07)";
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(0,130,251,0.25)";
            (e.currentTarget as HTMLButtonElement).style.color = "rgba(160,200,255,0.65)";
            (e.currentTarget as HTMLButtonElement).style.background = "none";
          }}
        >
          View Dashboard →
        </button>
      </div>

      <style>{`
        @keyframes floatY {
          0%, 100% { transform: translateY(0px); }
          50%       { transform: translateY(-7px); }
        }
      `}</style>
    </div>
  );
}
