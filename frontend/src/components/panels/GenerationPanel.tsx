"use client";

import { useRef, useState } from "react";
import { Loader2, Upload, ChevronRight } from "lucide-react";
import { World } from "@/lib/api";

const C = {
  border:       "rgba(80,65,45,0.08)",
  borderAccent: "rgba(0,130,251,0.30)",
  surface:      "rgba(26,22,19,0.03)",
  surfaceHover: "rgba(26,22,19,0.055)",
  text:         "#1A1613",
  textSub:      "rgba(26,22,19,0.60)",
  textMuted:    "rgba(26,22,19,0.35)",
  blue:         "#0082FB",
  blueLight:    "#00C8FF",
  gradBtn:      "linear-gradient(135deg, #0082FB 0%, #00C8FF 100%)",
  selectedBg:   "rgba(0,130,251,0.07)",
  errorText:    "#D93025",
  successText:  "#1E8A3C",
} as const;

const DEMO_SCENES = [
  { label: "Forest",    uri: "https://images.unsplash.com/photo-1448375240586-882707db888b?w=1280&q=80" },
  { label: "Mountains", uri: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1280&q=80" },
  { label: "Ruins",     uri: "https://images.unsplash.com/photo-1555993539-1732b0258235?w=1280&q=80" },
  { label: "Beach",     uri: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1280&q=80" },
] as const;

export type GenerateArgs = {
  display_name?: string;
  input_type: "image" | "text";
  media_asset_id?: string;
  image_uri?: string;
  text_prompt?: string;
  model_version: "Marble 0.1-mini" | "Marble 0.1-plus";
  seed?: number;
};

interface Props {
  onGenerate: (args: GenerateArgs) => Promise<void>;
  isGenerating: boolean;
  selectedWorld: World | null;
  onUploadImage: (file: File) => Promise<{ media_asset_id: string }>;
}

const SECTION_LABEL: React.CSSProperties = {
  fontSize: 10, color: C.textMuted,
  textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600,
  marginBottom: 8,
};

const INPUT_STYLE: React.CSSProperties = {
  width: "100%", padding: "8px 10px",
  borderRadius: 7, border: `1px solid ${C.border}`,
  background: C.surface,
  color: C.text, fontSize: 11.5, fontFamily: "inherit",
  outline: "none", boxSizing: "border-box",
  caretColor: C.blue,
};

export function GenerationPanel({ onGenerate, isGenerating, selectedWorld, onUploadImage }: Props) {
  const [inputMode,    setInputMode]    = useState<"demo" | "image" | "video" | "text">("demo");
  const [prompt,       setPrompt]       = useState("");
  const [videoUri,     setVideoUri]     = useState("");
  const [worldName,    setWorldName]    = useState("");
  const [imageUrl,     setImageUrl]     = useState("");
  const [imageIsUri,   setImageIsUri]   = useState(false);
  const [model,        setModel]        = useState<"Marble 0.1-mini" | "Marble 0.1-plus">("Marble 0.1-mini");
  const [seed,         setSeed]         = useState<string>("");
  const [uploading,    setUploading]    = useState(false);
  const [uploadedName, setUploadedName] = useState("");
  const [dragOver,     setDragOver]     = useState(false);
  const [selectedDemo, setSelectedDemo] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (file: File) => {
    setUploading(true);
    try {
      const { media_asset_id } = await onUploadImage(file);
      setImageUrl(media_asset_id);
      setImageIsUri(false);
      setUploadedName(file.name);
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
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
    inputMode === "text"  ? prompt.trim().length > 0 :
    inputMode === "demo"  ? selectedDemo !== null :
    inputMode === "video" ? videoUri.trim().length > 0 :
    imageUrl.length > 0;

  const handleGenerate = async () => {
    if (!canGenerate || isGenerating) return;
    const imageArg = imageIsUri ? { image_uri: imageUrl } : { media_asset_id: imageUrl };
    const seedNum = seed.trim() ? parseInt(seed.trim()) : undefined;
    await onGenerate({
      display_name: worldName.trim() || undefined,
      input_type: inputMode === "text" ? "text" : "image",
      ...(inputMode === "text"  ? { text_prompt: prompt.trim() } :
          inputMode === "video" ? { image_uri: videoUri.trim() } :
          imageArg),
      model_version: model,
      ...(seedNum !== undefined ? { seed: seedNum } : {}),
    });
    setPrompt(""); setImageUrl(""); setUploadedName("");
    setSelectedDemo(null); setImageIsUri(false); setWorldName("");
    setVideoUri(""); setSeed("");
  };

  const TABS = [
    { id: "demo",  label: "Demo"  },
    { id: "image", label: "Photo" },
    { id: "video", label: "Video" },
    { id: "text",  label: "Text"  },
  ] as const;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>

      {/* ── Scrollable content ── */}
      <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>

        {/* Header */}
        <div style={{ padding: "16px 16px 0" }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.text, letterSpacing: "-0.01em" }}>
            Generate
          </div>
          <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2 }}>
          3D world generation
          </div>
        </div>

        <div style={{ height: 1, background: C.border, margin: "12px 16px" }} />

        {/* World name */}
        <div style={{ padding: "0 16px 12px" }}>
          <div style={SECTION_LABEL}>World Name <span style={{ textTransform: "none", fontWeight: 400 }}>(optional)</span></div>
          <input
            type="text"
            value={worldName}
            onChange={e => setWorldName(e.target.value)}
            placeholder="Auto-generated if blank…"
            style={INPUT_STYLE}
            onFocus={e => (e.target.style.borderColor = C.borderAccent)}
            onBlur={e  => (e.target.style.borderColor = C.border)}
          />
        </div>

        {/* Input mode tabs */}
        <div style={{ padding: "0 16px 14px" }}>
          <div style={SECTION_LABEL}>Input</div>
          <div style={{
            display: "flex", gap: 3, padding: 3,
            background: "rgba(26,22,19,0.04)",
            borderRadius: 9, border: `1px solid ${C.border}`,
          }}>
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => setInputMode(id)}
                style={{
                  flex: 1, padding: "5px 0",
                  border: "none", borderRadius: 6,
                  background: inputMode === id ? "#fff" : "transparent",
                  boxShadow: inputMode === id ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  color: inputMode === id ? C.blue : C.textMuted,
                  fontFamily: "inherit", fontSize: 10, fontWeight: inputMode === id ? 600 : 400,
                display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
                cursor: "pointer", transition: "all 0.14s",
              }}
            >
              {label}
            </button>
            ))}
          </div>
        </div>

        {/* ── Demo scenes ── */}
        {inputMode === "demo" && (
          <div style={{ padding: "0 16px 14px" }}>
            <div style={SECTION_LABEL}>Quick Scene</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              {DEMO_SCENES.map((s, i) => (
                <button
                  key={s.label}
                  onClick={() => handleDemoSelect(i)}
                  style={{
                    position: "relative", overflow: "hidden",
                    height: 62, borderRadius: 8, border: "none", cursor: "pointer", padding: 0,
                    outline: selectedDemo === i ? `2px solid ${C.blue}` : "2px solid transparent",
                    outlineOffset: 1,
                    transition: "outline 0.12s, transform 0.1s",
                    transform: selectedDemo === i ? "scale(1.01)" : "scale(1)",
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.uri} alt={s.label} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  <div style={{
                    position: "absolute", inset: 0,
                    background: selectedDemo === i ? "rgba(0,130,251,0.25)" : "rgba(0,0,0,0.32)",
                    display: "flex", alignItems: "flex-end", padding: "5px 7px",
                    transition: "background 0.12s",
                  }}>
                    <span style={{ fontSize: 9, fontWeight: 700, color: "#fff", letterSpacing: "0.06em" }}>
                      {s.label.toUpperCase()}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Photo upload ── */}
        {inputMode === "image" && (
          <div style={{ padding: "0 16px 14px" }}>
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              style={{
                border: `1.5px dashed ${dragOver ? C.blue : C.border}`,
                borderRadius: 10,
                padding: uploadedName ? "16px 12px" : "28px 12px",
                textAlign: "center", cursor: "pointer",
                background: dragOver ? "rgba(0,130,251,0.05)" : uploadedName ? "rgba(0,130,251,0.03)" : C.surface,
                transition: "all 0.15s",
              }}
            >
              {uploading
                ? <Loader2 className="animate-spin" style={{ width: 18, height: 18, color: C.blue, margin: "0 auto 8px", display: "block" }} />
                : <Upload style={{ width: 18, height: 18, color: uploadedName ? C.blue : "rgba(26,22,19,0.25)", margin: "0 auto 8px", display: "block" }} />
              }
              <div style={{ fontSize: 11, color: uploadedName ? C.blue : C.textSub, fontWeight: uploadedName ? 500 : 400 }}>
                {uploading ? "Uploading…" : uploadedName || "Drop image or click to browse"}
              </div>
              {!uploadedName && !uploading && (
                <div style={{ fontSize: 9.5, color: C.textMuted, marginTop: 4 }}>JPG · PNG · WebP</div>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }}
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }} />
          </div>
        )}

        {/* ── Video URL ── */}
        {inputMode === "video" && (
          <div style={{ padding: "0 16px 14px" }}>
            <div style={{ fontSize: 10, color: C.textMuted, marginBottom: 8, lineHeight: 1.6 }}>
              Paste a direct video URL (mp4, mov). Under 100MB.
              <br />Spatial depth is extracted from motion.
            </div>
            <input
              type="url"
              value={videoUri}
              onChange={e => setVideoUri(e.target.value)}
              placeholder="https://example.com/scene.mp4"
              style={INPUT_STYLE}
              onFocus={e => (e.target.style.borderColor = C.borderAccent)}
              onBlur={e  => (e.target.style.borderColor = C.border)}
            />
            {videoUri && !videoUri.match(/^https?:\/\//) && (
              <div style={{ fontSize: 9.5, color: C.errorText, marginTop: 4 }}>Must be a full https:// URL</div>
            )}
          </div>
        )}

        {/* ── Text prompt ── */}
        {inputMode === "text" && (
          <div style={{ padding: "0 16px 14px" }}>
            <textarea
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="A misty forest at golden hour, dense ferns, shafts of light…"
              rows={5}
              style={{
                ...INPUT_STYLE,
                resize: "vertical", lineHeight: 1.65,
              }}
              onFocus={e => (e.target.style.borderColor = C.borderAccent)}
              onBlur={e  => (e.target.style.borderColor = C.border)}
            />
          </div>
        )}

        <div style={{ height: 1, background: C.border, margin: "0 16px 14px" }} />

        {/* ── Selected world info ── */}
        {selectedWorld && (
          <div style={{ padding: "0 16px 16px" }}>
            <div style={SECTION_LABEL}>Current World</div>
            <div style={{
              borderRadius: 9, border: `1px solid ${C.border}`,
              background: C.surface, overflow: "hidden",
            }}>
              {selectedWorld.thumbnail_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={selectedWorld.thumbnail_url} alt="thumbnail"
                  style={{ width: "100%", height: 72, objectFit: "cover", display: "block" }} />
              )}
              <div style={{ padding: "10px 12px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {selectedWorld.name}
                  </span>
                  <span style={{
                    fontSize: 9, padding: "2px 7px", borderRadius: 10, flexShrink: 0, fontWeight: 500,
                    color: selectedWorld.status === "complete" ? C.successText : selectedWorld.status === "failed" ? C.errorText : C.blue,
                    background: selectedWorld.status === "complete" ? "rgba(30,138,60,0.08)" : selectedWorld.status === "failed" ? "rgba(217,48,37,0.08)" : "rgba(0,130,251,0.08)",
                    border: `1px solid ${selectedWorld.status === "complete" ? "rgba(30,138,60,0.22)" : selectedWorld.status === "failed" ? "rgba(217,48,37,0.22)" : "rgba(0,130,251,0.22)"}`,
                  }}>
                    {selectedWorld.status}
                  </span>
                </div>
                <div style={{ fontSize: 9.5, color: C.textMuted, marginTop: 3 }}>
                  {selectedWorld.model_version} · {selectedWorld.input_type}
                </div>
                {selectedWorld.error && (
                  <div style={{ marginTop: 8, fontSize: 10, color: C.errorText, background: "rgba(217,48,37,0.05)", border: "1px solid rgba(217,48,37,0.14)", borderRadius: 6, padding: "6px 9px", lineHeight: 1.5 }}>
                    {selectedWorld.error}
                  </div>
                )}
                {selectedWorld.assets && selectedWorld.assets.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    {selectedWorld.assets.map(a => (
                      <a key={a.id} href={a.url} target="_blank" rel="noreferrer"
                        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0", borderTop: `1px solid ${C.border}`, textDecoration: "none", color: "inherit" }}>
                        <span style={{ fontSize: 10, color: C.textSub }}>{a.asset_type}</span>
                        <ChevronRight style={{ width: 10, height: 10, color: C.blue }} />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Sticky footer: model + seed + generate ── */}
      <div style={{
        flexShrink: 0,
        borderTop: `1px solid ${C.border}`,
        padding: "12px 16px 14px",
        background: "rgba(243,240,234,0.6)",
        backdropFilter: "blur(8px)",
      }}>

        {/* Model selector */}
        <div style={{ marginBottom: 10 }}>
          <div style={{ ...SECTION_LABEL, marginBottom: 6 }}>Model</div>
          <div style={{ display: "flex", gap: 5 }}>
            {([
              ["Marble 0.1-mini", "Mini", "~35s"],
              ["Marble 0.1-plus", "Plus", "~5 min"],
            ] as const).map(([val, label, desc]) => (
              <button
                key={val}
                onClick={() => setModel(val)}
                style={{
                  flex: 1, padding: "6px 8px",
                  border: `1px solid ${model === val ? C.borderAccent : C.border}`,
                  borderRadius: 7,
                  background: model === val ? C.selectedBg : "transparent",
                  cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                  transition: "all 0.12s",
                }}
              >
                <div style={{ fontSize: 11, color: model === val ? C.blue : C.text, fontWeight: model === val ? 600 : 400 }}>
                  {label}
                </div>
                <div style={{ fontSize: 9, color: C.textMuted, marginTop: 1 }}>{desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Seed input */}
        <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 10, color: C.textMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.07em", flexShrink: 0 }}>
            Seed
          </span>
          <input
            type="number"
            value={seed}
            onChange={e => setSeed(e.target.value)}
            placeholder="random"
            min={0}
            max={999999}
            style={{
              flex: 1, padding: "5px 8px",
              borderRadius: 6, border: `1px solid ${C.border}`,
              background: C.surface, color: C.text,
              fontSize: 11, fontFamily: "inherit", outline: "none",
            }}
            onFocus={e => (e.target.style.borderColor = C.borderAccent)}
            onBlur={e  => (e.target.style.borderColor = C.border)}
          />
          {seed && (
            <button
              onClick={() => setSeed("")}
              style={{ fontSize: 9, color: C.textMuted, border: "none", background: "none", cursor: "pointer", padding: 0, fontFamily: "inherit" }}
            >
              clear
            </button>
          )}
        </div>

        {/* Generate button */}
        <button
          onClick={handleGenerate}
          disabled={!canGenerate || isGenerating}
          style={{
            width: "100%", height: 38, borderRadius: 9,
            background: (!canGenerate || isGenerating) ? "rgba(26,22,19,0.05)" : C.gradBtn,
            color: (!canGenerate || isGenerating) ? C.textMuted : "#fff",
            border: (!canGenerate || isGenerating) ? `1px solid ${C.border}` : "none",
            fontSize: 12, fontWeight: 600, letterSpacing: "-0.01em",
            cursor: (!canGenerate || isGenerating) ? "not-allowed" : "pointer",
            display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
            fontFamily: "inherit",
            transition: "opacity 0.15s, transform 0.1s",
            boxShadow: (!canGenerate || isGenerating) ? "none" : "0 2px 8px rgba(0,130,251,0.30)",
          }}
          onMouseEnter={e => {
            if (canGenerate && !isGenerating) {
              (e.currentTarget as HTMLElement).style.opacity = "0.88";
              (e.currentTarget as HTMLElement).style.transform = "translateY(-1px)";
            }
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLElement).style.opacity = "1";
            (e.currentTarget as HTMLElement).style.transform = "translateY(0)";
          }}
        >
          {isGenerating
            ? <><Loader2 className="animate-spin" style={{ width: 12, height: 12 }} />Generating…</>
            : "Generate World"
          }
        </button>
      </div>
    </div>
  );
}
