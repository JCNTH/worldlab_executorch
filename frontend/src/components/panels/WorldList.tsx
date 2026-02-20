"use client";

import { Loader2 } from "lucide-react";
import { World } from "@/lib/api";

const C = {
  border:       "rgba(80,65,45,0.08)",
  text:         "#1A1613",
  textSub:      "rgba(26,22,19,0.60)",
  textMuted:    "rgba(26,22,19,0.35)",
  selectedBg:   "rgba(0,130,251,0.07)",
  hoverBg:      "rgba(26,22,19,0.03)",
  blue:         "#0082FB",
  errorText:    "#D93025",
  successText:  "#1E8A3C",
} as const;

const STATUS = {
  pending:    { color: "rgba(26,22,19,0.35)", label: "Queued" },
  processing: { color: "#0082FB",             label: "Generating" },
  complete:   { color: "#1E8A3C",             label: "Ready" },
  failed:     { color: "#D93025",             label: "Failed" },
} as const;

function timeAgo(dateStr: string): string {
  const s = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (s < 60)    return "just now";
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

interface Props {
  worlds: World[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  isLoading: boolean;
}

export function WorldList({ worlds, selectedId, onSelect, isLoading }: Props) {
  if (isLoading) {
    return (
      <div style={{ padding: "28px 16px" }}>
        <span style={{ fontSize: 11, color: C.textMuted }}>Loading worlds…</span>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>

      {/* Section header */}
      <div style={{
        padding: "14px 16px 8px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <span style={{
          fontSize: 10, fontWeight: 600, color: C.textMuted,
          textTransform: "uppercase", letterSpacing: "0.08em",
        }}>
          Worlds
        </span>
        {worlds.length > 0 && (
          <span style={{
            fontSize: 10, color: C.blue, fontWeight: 600,
            background: "rgba(0,130,251,0.09)",
            borderRadius: 10, padding: "1px 7px",
          }}>
            {worlds.length}
          </span>
        )}
      </div>

      {/* Empty state */}
      {worlds.length === 0 && (
        <div style={{
          padding: "32px 16px",
          display: "flex", flexDirection: "column", gap: 6,
        }}>
          <div style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.7 }}>
            No worlds yet
          </div>
          <div style={{ fontSize: 10, color: "rgba(0,130,251,0.7)", fontWeight: 500 }}>
            Generate one →
          </div>
        </div>
      )}

      {/* World items */}
      <div style={{ padding: "2px 8px 16px", display: "flex", flexDirection: "column", gap: 2 }}>
        {worlds.map(w => {
          const selected = w.id === selectedId;
          const status = STATUS[w.status as keyof typeof STATUS] ?? { color: C.textMuted, label: w.status };
          const isPulse = w.status === "processing";

          return (
            <button
              key={w.id}
              onClick={() => onSelect(w.id)}
              style={{
                width: "100%", textAlign: "left",
                padding: "9px 10px",
                border: "none", borderRadius: 8,
                background: selected ? C.selectedBg : "transparent",
                cursor: "pointer", fontFamily: "inherit",
                transition: "background 0.13s",
                position: "relative",
              }}
              onMouseEnter={e => { if (!selected) (e.currentTarget as HTMLElement).style.background = C.hoverBg; }}
              onMouseLeave={e => { if (!selected) (e.currentTarget as HTMLElement).style.background = "transparent"; }}
            >
              {/* Blue left accent line when selected */}
              {selected && (
                <div style={{
                  position: "absolute", left: 0, top: "50%",
                  transform: "translateY(-50%)",
                  width: 2.5, height: "52%",
                  borderRadius: "0 3px 3px 0",
                  background: C.blue,
                }} />
              )}

              <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}>
                {/* Thumbnail */}
                <div style={{
                  width: 30, height: 30, borderRadius: 7, flexShrink: 0,
                  overflow: "hidden",
                  background: selected ? "rgba(0,130,251,0.10)" : "rgba(26,22,19,0.055)",
                  border: selected ? "1px solid rgba(0,130,251,0.18)" : `1px solid ${C.border}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  marginTop: 1,
                }}>
                  {w.thumbnail_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={w.thumbnail_url}
                      alt={w.name}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <span style={{
                      fontSize: 10, fontWeight: 600,
                      color: selected ? C.blue : "rgba(26,22,19,0.28)",
                      lineHeight: 1,
                    }}>
                      {w.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>

                {/* Text content */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 12, fontWeight: selected ? 500 : 400,
                    color: selected ? C.text : C.textSub,
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    lineHeight: 1.35,
                  }}>
                    {w.name}
                  </div>
                  <div style={{
                    display: "flex", alignItems: "center", gap: 4,
                    marginTop: 3, flexWrap: "nowrap",
                  }}>
                    <div
                      className={isPulse ? "pulse" : ""}
                      style={{ width: 4, height: 4, borderRadius: "50%", background: status.color, flexShrink: 0 }}
                    />
                    <span style={{ fontSize: 9.5, color: status.color, fontWeight: 500 }}>
                      {status.label}
                    </span>
                    <span style={{ fontSize: 9, color: C.textMuted }}>·</span>
                    <span style={{ fontSize: 9, color: C.textMuted }}>
                      {w.model_version.replace(/^Marble\s+\d+\.\d+-?/i, "")}
                    </span>
                    <span style={{ fontSize: 9, color: C.textMuted }}>·</span>
                    <span style={{ fontSize: 9, color: C.textMuted }}>
                      {timeAgo(w.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
