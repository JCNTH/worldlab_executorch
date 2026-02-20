"use client";

import { Suspense, useState, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, Trash2, Wifi, WifiOff } from "lucide-react";

import { api, World } from "@/lib/api";
import { WorldList } from "@/components/panels/WorldList";
import { WorldViewer } from "@/components/viewer/WorldViewer";
import { GenerationPanel, GenerateArgs } from "@/components/panels/GenerationPanel";
import { useWorldStream } from "@/hooks/useWorldStream";
import { subscribeToNewJobs } from "@/lib/supabase";

const C = {
  bg:           "#F8F5F0",
  panel:        "#F3F0EA",
  border:       "rgba(80,65,45,0.08)",
  text:         "#1A1613",
  textMuted:    "rgba(26,22,19,0.35)",
  blue:         "#0082FB",
  errorText:    "#D93025",
  successText:  "#1E8A3C",
} as const;

function DashboardInner() {
  const queryClient  = useQueryClient();
  const searchParams = useSearchParams();
  const router       = useRouter();
  const initialId    = searchParams.get("id") ? Number(searchParams.get("id")) : null;

  const [selectedId,   setSelectedId]   = useState<number | null>(initialId);
  const [isGenerating, setIsGenerating] = useState(false);
  const [apiKeySet,    setApiKeySet]    = useState<boolean | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["worlds"],
    queryFn: api.listWorlds,
    refetchInterval: 12000,
  });

  const worlds: World[] = data?.worlds ?? [];
  const selectedWorld   = worlds.find(w => w.id === selectedId) ?? null;
  const processingCount = worlds.filter(w => w.status === "processing" || w.status === "pending").length;

  useWorldStream(selectedId, selectedWorld?.status);

  useEffect(() => {
    api.getHealth()
      .then(h => setApiKeySet(h.worldlabs_key_set))
      .catch(() => setApiKeySet(false));
  }, []);

  // Auto-select first world if none selected (e.g. when landing without ?id=)
  useEffect(() => {
    if (selectedId === null && worlds.length > 0) setSelectedId(worlds[0].id);
  }, [worlds, selectedId]);

  // Supabase Realtime — auto-refresh when mobile triggers a new generation
  useEffect(() => {
    const unsub = subscribeToNewJobs((worldId) => {
      queryClient.invalidateQueries({ queryKey: ["worlds"] });
      if (worldId !== null) setSelectedId(worldId);
    });
    return unsub;
  }, [queryClient]);

  const handleGenerate = useCallback(async (args: GenerateArgs) => {
    setIsGenerating(true);
    try {
      const world = await api.createWorld(args);
      setSelectedId(world.id);
      queryClient.invalidateQueries({ queryKey: ["worlds"] });
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  }, [queryClient]);

  const handleUploadImage = useCallback(async (file: File): Promise<{ media_asset_id: string }> => {
    return api.uploadImage(file);
  }, []);

  const handleDelete = useCallback(async () => {
    if (!selectedWorld) return;
    if (!window.confirm(`Delete "${selectedWorld.name}"? This cannot be undone.`)) return;
    try {
      await api.deleteWorld(selectedWorld.id);
      setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: ["worlds"] });
    } catch (err) {
      console.error("Delete failed:", err);
    }
  }, [selectedWorld, queryClient]);

  return (
    <div style={{
      height: "100vh",
      display: "flex",
      flexDirection: "column",
      background: C.bg,
      color: C.text,
      fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif',
      overflow: "hidden",
    }}>

      {/* Header */}
      <header style={{
        height: 44,
        borderBottom: `1px solid ${C.border}`,
        padding: "0 16px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexShrink: 0,
        background: C.panel,
        boxShadow: "0 1px 0 rgba(80,65,45,0.04)",
      }}>

        {/* Left: Wordmark + count */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            onClick={() => router.push("/")}
            style={{
              border: "none", background: "none", padding: 0,
              cursor: "pointer", fontFamily: "inherit",
              fontSize: 14, fontWeight: 600, color: C.text, letterSpacing: "-0.025em",
            }}
          >
            WorldGen
          </button>
          {worlds.length > 0 && (
            <>
              <div style={{ width: 1, height: 14, background: C.border }} />
              <span style={{ fontSize: 11, color: C.textMuted }}>
                {worlds.length} world{worlds.length !== 1 ? "s" : ""}
              </span>
            </>
          )}
        </div>

        {/* Right: Status + actions */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>

          {processingCount > 0 && (
            <div style={{
              display: "flex", alignItems: "center", gap: 5,
              padding: "3px 9px", borderRadius: 20,
              background: "rgba(0,130,251,0.07)",
              border: "1px solid rgba(0,130,251,0.15)",
            }}>
              <Loader2 className="animate-spin" style={{ width: 9, height: 9, color: C.blue }} />
              <span style={{ fontSize: 10, color: C.blue, fontWeight: 500 }}>
                {processingCount} generating
              </span>
            </div>
          )}

          {apiKeySet !== null && (
            <div style={{
              display: "flex", alignItems: "center", gap: 5,
              padding: "3px 9px", borderRadius: 20,
              background: apiKeySet ? "rgba(30,138,60,0.07)" : "rgba(217,48,37,0.07)",
              border: `1px solid ${apiKeySet ? "rgba(30,138,60,0.18)" : "rgba(217,48,37,0.18)"}`,
            }}>
              {apiKeySet
                ? <Wifi  style={{ width: 9, height: 9, color: C.successText }} />
                : <WifiOff style={{ width: 9, height: 9, color: C.errorText }} />
              }
              <span style={{ fontSize: 10, color: apiKeySet ? C.successText : C.errorText, fontWeight: 500 }}>
                {apiKeySet ? "API Connected" : "No API Key"}
              </span>
            </div>
          )}

          {selectedWorld && (
            <>
              <div style={{ width: 1, height: 16, background: C.border }} />
              <button
                onClick={handleDelete}
                title="Delete selected world"
                style={{
                  display: "flex", alignItems: "center", gap: 5,
                  padding: "4px 9px", borderRadius: 6,
                  background: "transparent", border: "none",
                  color: C.textMuted, cursor: "pointer",
                  fontSize: 11, fontFamily: "inherit",
                  transition: "all 0.12s",
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLElement).style.color = C.errorText;
                  (e.currentTarget as HTMLElement).style.background = "rgba(217,48,37,0.06)";
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLElement).style.color = C.textMuted;
                  (e.currentTarget as HTMLElement).style.background = "transparent";
                }}
              >
                <Trash2 style={{ width: 11, height: 11 }} />
                Delete
              </button>
            </>
          )}
        </div>
      </header>

      {/* Body */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>

        {/* Left sidebar */}
        <aside style={{
          width: 208,
          borderRight: `1px solid ${C.border}`,
          overflowY: "auto",
          flexShrink: 0,
          background: C.panel,
        }}>
          <WorldList
            worlds={worlds}
            selectedId={selectedId}
            onSelect={setSelectedId}
            isLoading={isLoading}
          />
        </aside>

        {/* Center viewer */}
        <main style={{ flex: 1, position: "relative", minWidth: 0 }}>
          <WorldViewer world={selectedWorld} />

          {apiKeySet === false && (
            <div style={{
              position: "absolute", top: 16, left: "50%", transform: "translateX(-50%)",
              background: "rgba(255,255,255,0.92)",
              backdropFilter: "blur(8px)",
              borderRadius: 10,
              border: "1px solid rgba(217,48,37,0.20)",
              padding: "9px 16px",
              whiteSpace: "nowrap",
              boxShadow: "0 4px 16px rgba(0,0,0,0.07)",
            }}>
              <span style={{ fontSize: 11, color: C.errorText }}>
                Set{" "}
                <code style={{ fontFamily: "monospace", background: "rgba(0,0,0,0.05)", padding: "1px 5px", borderRadius: 3 }}>
                  WORLDLABS_API_KEY
                </code>
                {" "}in{" "}
                <code style={{ fontFamily: "monospace" }}>backend/.env</code>
              </span>
            </div>
          )}
        </main>

        {/* Right panel */}
        <aside style={{
          width: 264,
          borderLeft: `1px solid ${C.border}`,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          background: C.panel,
          overflow: "hidden",
        }}>
          <GenerationPanel
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
            selectedWorld={selectedWorld}
            onUploadImage={handleUploadImage as (f: File) => Promise<{ media_asset_id: string }>}
          />
        </aside>
      </div>
    </div>
  );
}

// useSearchParams requires Suspense in Next.js App Router
export default function Dashboard() {
  return (
    <Suspense fallback={
      <div style={{
        height: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        background: "#F8F5F0", color: "rgba(26,22,19,0.35)",
        fontFamily: '"DM Sans", system-ui, sans-serif', fontSize: 13,
      }}>
        Loading…
      </div>
    }>
      <DashboardInner />
    </Suspense>
  );
}
