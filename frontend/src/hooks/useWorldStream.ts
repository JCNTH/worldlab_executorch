"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8024";

interface StreamCallbacks {
  onComplete?: (worldId: number, worldName?: string) => void;
  onFailed?:   (worldId: number) => void;
}

/**
 * Connects to /worlds/:id/stream (SSE) while the world is processing.
 * Fires onComplete/onFailed callbacks when the world reaches a terminal state.
 * Falls back gracefully to the polling interval on SSE disconnection.
 */
export function useWorldStream(
  worldId: number | null,
  status: string | undefined,
  callbacks?: StreamCallbacks,
) {
  const queryClient = useQueryClient();
  const esRef = useRef<EventSource | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    if (!worldId || (status !== "processing" && status !== "pending")) {
      esRef.current?.close();
      esRef.current = null;
      return;
    }

    if (esRef.current) return;

    const es = new EventSource(`${BASE}/worlds/${worldId}/stream`);
    esRef.current = es;

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type !== "status") return;

        // Optimistically update cache including live progress message
        queryClient.setQueryData(["worlds"], (old: { worlds: unknown[] } | undefined) => {
          if (!old) return old;
          return {
            worlds: old.worlds.map((w: unknown) => {
              const world = w as { id: number; status: string; thumbnail_url?: string; error?: string };
              if (world.id !== worldId) return world;
              return {
                ...world,
                status: data.status,
                thumbnail_url: data.thumbnail_url ?? world.thumbnail_url,
                error: data.status === "processing" ? data.progress_msg ?? world.error : data.error ?? world.error,
              };
            }),
          };
        });

        if (data.status === "complete" || data.status === "failed") {
          // Full refetch to get assets
          queryClient.invalidateQueries({ queryKey: ["worlds"] });

          if (data.status === "complete") {
            callbacksRef.current?.onComplete?.(worldId, data.name);
          } else {
            callbacksRef.current?.onFailed?.(worldId);
          }

          es.close();
          esRef.current = null;
        }
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      es.close();
      esRef.current = null;
    };

    return () => {
      es.close();
      esRef.current = null;
    };
  }, [worldId, status, queryClient]);
}
