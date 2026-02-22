"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { api } from "@/lib/api";

const C = {
  bg:           "#F5F2EC",
  border:       "rgba(80,65,45,0.10)",
  borderAccent: "rgba(0,130,251,0.30)",
  borderDash:   "rgba(80,65,45,0.14)",
  surface:      "rgba(0,0,0,0.03)",
  text:         "#18160F",
  textSub:      "rgba(24,22,15,0.58)",
  textMuted:    "rgba(24,22,15,0.36)",
  blue:         "#0082FB",
  blueLight:    "#00C8FF",
  gradBtn:      "linear-gradient(135deg, #0082FB 0%, #00C8FF 100%)",
  selectedBg:   "rgba(0,130,251,0.07)",
  errorText:    "#D93025",
} as const;

const DEMO_SCENES = [
  { label: "Forest",    uri: "https://images.unsplash.com/photo-1448375240586-882707db888b?w=1280&q=80" },
  { label: "Mountains", uri: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1280&q=80" },
  { label: "Ruins",     uri: "https://images.unsplash.com/photo-1555993539-1732b0258235?w=1280&q=80" },
  { label: "Beach",     uri: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1280&q=80" },
] as const;

interface Props {
  onSuccess: (worldId: number) => void;
}

export function GenerateCard({ onSuccess }: Props) {
  const [mode,         setMode]         = useState<"demo" | "image" | "text">("demo");
  const [prompt,       setPrompt]       = useState("");
  const [imageUrl,     setImageUrl]     = useState("");
  const [imageIsUri,   setImageIsUri]   = useState(false);
  const [uploadedName, setUploadedName] = useState("");
  const [selectedDemo, setSelectedDemo] = useState<number | null>(null);
  const [model,        setModel]        = useState<"Marble 0.1-mini" | "Marble 0.1-plus">("Marble 0.1-plus");
  const [uploading,    setUploading]    = useState(false);
  const [generating,   setGenerating]   = useState(false);
  const [dragOver,     setDragOver]     = useState(false);
  const [error,        setError]        = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const { media_asset_id } = await api.uploadImage(file);
      setImageUrl(media_asset_id);
      setImageIsUri(false);
      setUploadedName(file.name);
    } catch {
      setError("Upload failed. Check backend connection.");
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f?.type.startsWith("image/")) handleFileSelect(f);
  };

  const handleDemoSelect = (idx: number) => {
    setSelectedDemo(idx);
    setImageUrl(DEMO_SCENES[idx].uri);
    setImageIsUri(true);
    setUploadedName(DEMO_SCENES[idx].label);
  };

  const canGenerate =
    mode === "text"  ? prompt.trim().length > 0 :
    mode === "demo"  ? selectedDemo !== null :
    imageUrl.length > 0;

  const handleGenerate = async () => {
    if (!canGenerate || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const imageArg = imageIsUri ? { image_uri: imageUrl } : { media_asset_id: imageUrl };
      const world = await api.createWorld({
        input_type:    mode === "text" ? "text" : "image",
        model_version: model,
        ...(mode === "text" ? { text_prompt: prompt.trim() } : imageArg),
      });
      onSuccess(world.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed");
      setGenerating(false);
    }
  };

  const MODES: { id: "demo" | "image" | "text"; label: string }[] = [
    { id: "demo",  label: "Demo scene" },
    { id: "image", label: "Photo"      },
    { id: "text",  label: "Text"       },
  ];

  return (
    <div style={{
      background: C.bg,
      borderRadius: 16,
      border: `1px solid ${C.border}`,
      boxShadow: "0 12px 48px rgba(0,0,0,0.45), 0 2px 8px rgba(0,0,0,0.25)",
      overflow: "hidden",
      width: "100%",
      maxWidth: 560,
    }}>

      {/* Mode tabs */}
      <div style={{
      display: "flex",
      borderBottom: `1px solid ${C.border}`,
      background: "rgba(0,0,0,0.025)",
    }}>
        {MODES.map(m => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            style={{
              flex: 1,
              padding: "12px 0",
              border: "none",
              background: "transparent",
              borderBottom: mode === m.id ? `2px solid ${C.blue}` : "2px solid transparent",
              color: mode === m.id ? C.blue : C.textMuted,
              fontFamily: "inherit",
              fontSize: 13,
              fontWeight: mode === m.id ? 600 : 400,
              cursor: "pointer",
              transition: "all 0.14s",
              letterSpacing: "-0.005em",
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Content area */}
      <div style={{ padding: "20px 20px 0" }}>

        {/* Demo grid */}
        {mode === "demo" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {DEMO_SCENES.map((s, i) => (
              <button
                key={s.label}
                onClick={() => handleDemoSelect(i)}
                style={{
                  position: "relative", overflow: "hidden",
                  height: 88, borderRadius: 10,
                  border: "none", cursor: "pointer", padding: 0,
                  outline: selectedDemo === i ? `2px solid ${C.blue}` : "2px solid transparent",
                  outlineOffset: 2,
                  transition: "outline 0.12s, transform 0.1s",
                  transform: selectedDemo === i ? "scale(1.015)" : "scale(1)",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.uri} alt={s.label} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                <div style={{
                  position: "absolute", inset: 0,
                  background: selectedDemo === i ? "rgba(0,130,251,0.22)" : "rgba(0,0,0,0.28)",
                  display: "flex", alignItems: "flex-end",
                  padding: "6px 8px",
                  transition: "background 0.12s",
                }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: "#fff", letterSpacing: "0.07em" }}>
                    {s.label.toUpperCase()}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Photo upload */}
        {mode === "image" && (
          <div
            onClick={() => !uploading && fileRef.current?.click()}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            style={{
              border: `1.5px dashed ${dragOver ? C.blue : C.borderDash}`,
              borderRadius: 9,
              padding: "32px 24px",
              textAlign: "center",
              cursor: uploading ? "default" : "pointer",
              background: dragOver ? "rgba(0,130,251,0.04)" : uploadedName ? "rgba(0,130,251,0.02)" : C.surface,
              transition: "all 0.15s",
            }}
          >
            {uploading ? (
              <Loader2 className="animate-spin" style={{ width: 22, height: 22, color: C.blue, margin: "0 auto 10px", display: "block" }} />
            ) : (
              <Upload style={{
                width: 22, height: 22,
                color: uploadedName ? C.blue : "rgba(17,17,16,0.22)",
                margin: "0 auto 10px", display: "block",
              }} />
            )}
            <div style={{ fontSize: 14, color: uploadedName ? C.blue : C.textSub, fontWeight: uploadedName ? 500 : 400 }}>
              {uploading ? "Uploading…" : uploadedName || "Drop a photo or click to browse"}
            </div>
            {!uploadedName && !uploading && (
              <div style={{ fontSize: 11, color: C.textMuted, marginTop: 5 }}>JPG · PNG · WebP</div>
            )}
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          style={{ display: "none" }}
          onChange={e => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }}
        />

        {/* Text prompt */}
        {mode === "text" && (
          <textarea
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            placeholder="A misty forest at golden hour, dense ferns, shafts of light filtering through the canopy…"
            rows={4}
            style={{
              width: "100%",
              padding: "14px 16px",
              borderRadius: 9,
              border: `1px solid ${C.border}`,
              background: C.surface,
              color: C.text,
              fontSize: 14,
              fontFamily: "inherit",
              resize: "vertical",
              outline: "none",
              boxSizing: "border-box",
              lineHeight: 1.65,
              caretColor: C.blue,
              transition: "border-color 0.14s",
            }}
            onFocus={e => (e.target.style.borderColor = C.borderAccent)}
            onBlur={e  => (e.target.style.borderColor = C.border)}
          />
        )}

      </div>

      {/* Generate row — model toggle inline left, button fills right */}
      <div style={{ padding: 20 }}>
        {error && (
          <div style={{ fontSize: 11, color: C.errorText, marginBottom: 8 }}>
            {error}
          </div>
        )}
        <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
          {/* Inline Mini / Plus toggle */}
          <div style={{
            display: "flex",
            border: `1px solid ${C.border}`,
            borderRadius: 9,
            overflow: "hidden",
            flexShrink: 0,
          }}>
            {([
              ["Marble 0.1-mini", "Mini"],
              ["Marble 0.1-plus", "Plus"],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setModel(val)}
                style={{
                  padding: "0 14px",
                  border: "none",
                  borderRight: val === "Marble 0.1-mini" ? `1px solid ${C.border}` : "none",
                  background: model === val ? C.selectedBg : "transparent",
                  color: model === val ? C.blue : C.textMuted,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontSize: 12,
                  fontWeight: model === val ? 600 : 400,
                  transition: "all 0.12s",
                  whiteSpace: "nowrap",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Generate button */}
          <button
            onClick={handleGenerate}
            disabled={!canGenerate || generating}
            style={{
              flex: 1,
              height: 44,
              borderRadius: 9,
              background: (!canGenerate || generating) ? "rgba(0,0,0,0.05)" : C.gradBtn,
              color: (!canGenerate || generating) ? C.textMuted : "#fff",
              border: (!canGenerate || generating) ? `1px solid ${C.border}` : "none",
              fontSize: 14,
              fontWeight: 600,
              letterSpacing: "-0.01em",
              cursor: (!canGenerate || generating) ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              fontFamily: "inherit",
              transition: "opacity 0.15s, transform 0.1s",
              boxShadow: (!canGenerate || generating) ? "none" : "0 2px 12px rgba(0,130,251,0.32)",
            }}
            onMouseEnter={e => {
              if (canGenerate && !generating) {
                (e.currentTarget as HTMLElement).style.opacity = "0.88";
                (e.currentTarget as HTMLElement).style.transform = "translateY(-1px)";
              }
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLElement).style.opacity = "1";
              (e.currentTarget as HTMLElement).style.transform = "translateY(0)";
            }}
          >
            {generating
              ? <><Loader2 className="animate-spin" style={{ width: 14, height: 14 }} />Generating…</>
              : "Generate World"
            }
          </button>
        </div>
      </div>
    </div>
  );
}
