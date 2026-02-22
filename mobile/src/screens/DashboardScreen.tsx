/**
 * DashboardScreen — World list with Liquid Glass styling.
 *
 * Glass header, blob background, glass world cards.
 * Polls GET /worlds every 8 seconds.
 *
 * References:
 *   - WWDC 2025 Session 219: glass for navigation layer
 *   - Yumi glass CSS patterns
 *   - expo-blur: https://docs.expo.dev/versions/latest/sdk/blur-view/
 */

import React, { useState, useEffect, useCallback } from "react";
import {
  View, Text, FlatList, Image, StyleSheet,
  ActivityIndicator, RefreshControl, Platform,
} from "react-native";
import { BlurView } from "expo-blur";
import { api, World } from "../lib/api";

const C = {
  bg:        "#F8F5F0",
  text:      "#1A1613",
  textSub:   "rgba(26,22,19,0.55)",
  textMuted: "rgba(26,22,19,0.30)",
  blue:      "#0082FB",
  green:     "#1E8A3C",
  error:     "#D93025",
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function statusColor(status: string): string {
  switch (status) {
    case "complete": return C.green;
    case "processing": case "pending": return C.blue;
    case "failed": return C.error;
    default: return C.textMuted;
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case "pending": return "Queued";
    case "processing": return "Generating";
    case "complete": return "Ready";
    case "failed": return "Failed";
    default: return status;
  }
}

function WorldRow({ world }: { world: World }) {
  return (
    <View style={s.rowOuter}>
      <BlurView intensity={30} tint="systemThinMaterial" style={s.rowBlur}>
        <View style={s.rowTint} />
        <View style={s.rowContent}>
          {/* Thumbnail */}
          <View style={s.thumb}>
            {world.thumbnail_url ? (
              <Image source={{ uri: world.thumbnail_url }} style={s.thumbImg} />
            ) : (
              <Text style={s.thumbLetter}>
                {world.name?.charAt(0)?.toUpperCase() ?? "W"}
              </Text>
            )}
          </View>

          {/* Info */}
          <View style={s.info}>
            <Text style={s.worldName} numberOfLines={1}>{world.name}</Text>
            <View style={s.meta}>
              <View style={[s.statusDot, { backgroundColor: statusColor(world.status) }]} />
              <Text style={[s.statusText, { color: statusColor(world.status) }]}>
                {statusLabel(world.status)}
              </Text>
              <Text style={s.separator}>·</Text>
              <Text style={s.timeText}>{relativeTime(world.created_at)}</Text>
            </View>
          </View>
        </View>
      </BlurView>
    </View>
  );
}

export default function DashboardScreen() {
  const [worlds, setWorlds] = useState<World[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchWorlds = useCallback(async () => {
    try {
      const data = await api.listWorlds();
      setWorlds(data);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchWorlds();
    const interval = setInterval(fetchWorlds, 8000);
    return () => clearInterval(interval);
  }, [fetchWorlds]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchWorlds();
    setRefreshing(false);
  }, [fetchWorlds]);

  const processingCount = worlds.filter(w => w.status === "processing" || w.status === "pending").length;

  return (
    <View style={s.root}>
      {/* Ambient blob */}

      {/* Glass header */}
      <View style={s.headerWrap}>
        <BlurView intensity={70} tint="systemThinMaterial" style={s.headerBlur}>
          <View style={s.headerTint} />
          <View style={s.headerContent}>
            <Text style={s.title}>Worlds</Text>
            <View style={s.headerRight}>
              {processingCount > 0 && (
                <View style={s.badge}>
                  <ActivityIndicator color={C.blue} size={8} />
                  <Text style={s.badgeText}>{processingCount}</Text>
                </View>
              )}
              <Text style={s.count}>{worlds.length}</Text>
            </View>
          </View>
        </BlurView>
      </View>

      {/* List */}
      {loading ? (
        <View style={s.empty}>
          <ActivityIndicator color={C.blue} />
        </View>
      ) : worlds.length === 0 ? (
        <View style={s.empty}>
          <Text style={s.emptyTitle}>No worlds yet</Text>
          <Text style={s.emptySubtitle}>
            Capture a photo to generate your first 3D world
          </Text>
        </View>
      ) : (
        <FlatList
          data={worlds}
          keyExtractor={w => String(w.id)}
          renderItem={({ item }) => <WorldRow world={item} />}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.blue} />
          }
        />
      )}
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },

  // Glass header
  headerWrap: { overflow: "hidden" },
  headerBlur: { overflow: "hidden" },
  headerTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  headerContent: {
    height: 88, paddingTop: 48, paddingHorizontal: 20,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
  },
  title: { fontSize: 18, fontWeight: "600", color: C.text, letterSpacing: -0.3 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: 10, backgroundColor: "rgba(0,130,251,0.08)",
  },
  badgeText: { fontSize: 11, fontWeight: "600", color: C.blue },
  count: { fontSize: 13, color: C.textMuted, fontWeight: "500" },

  // List
  list: { paddingHorizontal: 16, paddingBottom: 120, paddingTop: 8 },

  // Glass world row
  rowOuter: {
    marginBottom: 8, borderRadius: 16, overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.2)",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
      },
      default: { elevation: 3 },
    }),
  },
  rowBlur: { overflow: "hidden" },
  rowTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  rowContent: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingVertical: 14, paddingHorizontal: 16,
  },
  thumb: {
    width: 40, height: 40, borderRadius: 10,
    backgroundColor: "rgba(26,22,19,0.04)",
    alignItems: "center", justifyContent: "center",
    overflow: "hidden",
  },
  thumbImg: { width: 40, height: 40 },
  thumbLetter: { fontSize: 15, fontWeight: "600", color: C.textMuted },

  info: { flex: 1 },
  worldName: { fontSize: 14, fontWeight: "500", color: C.text, marginBottom: 2 },
  meta: { flexDirection: "row", alignItems: "center", gap: 5 },
  statusDot: { width: 5, height: 5, borderRadius: 2.5 },
  statusText: { fontSize: 11, fontWeight: "500" },
  separator: { color: C.textMuted, fontSize: 11 },
  timeText: { fontSize: 11, color: C.textMuted },

  // Empty state
  empty: {
    flex: 1, alignItems: "center", justifyContent: "center",
    paddingHorizontal: 40,
  },
  emptyTitle: { fontSize: 15, fontWeight: "600", color: C.text, marginBottom: 4 },
  emptySubtitle: { fontSize: 12, color: C.textSub, textAlign: "center", lineHeight: 18 },
});
