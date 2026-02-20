/**
 * SegmentScreen — Tap a person in a Ray-Ban photo to segment them out,
 * then generate them inside any world preset.
 *
 * ExecuTorch pipeline:
 *   1. Image encoder runs once on the full photo (~200ms, cached)
 *   2. User taps the person → point prompt passed to mask decoder (~10ms)
 *   3. Mask applied to photo → transparent-background PNG cutout
 *   4. Cutout + world text prompt → WorldLabs Marble → 3D world
 *
 * The SAM 2 encoder/decoder split is intentional: encode once, decode fast
 * on every tap so the UI feels instant after the first processing step.
 */

import React, { useRef, useState, useCallback } from "react";
import {
  View, Text, Image, TouchableOpacity, ScrollView,
  StyleSheet, Dimensions, ActivityIndicator,
  LayoutChangeEvent, GestureResponderEvent, Animated,
} from "react-native";
import * as FileSystem from "expo-file-system";
import { api, sam2, WORLD_PRESETS, WorldPreset } from "../lib/api";
import { notifyWorldCreated } from "../lib/supabase";

const { width: SW, height: SH } = Dimensions.get("window");

const C = {
  bg:        "#050B18",
  surface:   "rgba(255,255,255,0.04)",
  border:    "rgba(255,255,255,0.08)",
  text:      "#E8EAF0",
  textSub:   "rgba(232,234,240,0.60)",
  textMuted: "rgba(232,234,240,0.35)",
  blue:      "#0082FB",
  cyan:      "#00C8FF",
  green:     "#00C878",
  purple:    "#9B5DE5",
  error:     "#FF4B4B",
};

type Phase =
  | "ready"       // photo loaded, waiting for tap
  | "encoding"    // SAM2 image encoder running
  | "selecting"   // encoder done, waiting for tap / re-tap
  | "decoding"    // mask decoder running on tap point
  | "segmented"   // mask ready, showing cutout preview
  | "uploading"
  | "generating"
  | "done"
  | "error";

interface Props {
  photoUri: string;
  onWorldCreated?: (worldId: number) => void;
  onBack?: () => void;
}

interface TapPoint { x: number; y: number }  // normalised 0-1

export default function SegmentScreen({ photoUri, onWorldCreated, onBack }: Props) {
  const [phase,        setPhase]        = useState<Phase>("ready");
  const [statusMsg,    setStatusMsg]    = useState("Tap the person you want to place in a world");
  const [tapPoint,     setTapPoint]     = useState<TapPoint | null>(null);
  const [cutoutUri,    setCutoutUri]    = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<WorldPreset>(WORLD_PRESETS[0]);
  const [error,        setError]        = useState<string | null>(null);

  // Layout of the photo view (needed to convert tap px → normalised coords)
  const imgLayout = useRef({ width: 1, height: 1 });
  const encodeStarted = useRef(false);

  // Tap indicator scale animation
  const tapAnim = useRef(new Animated.Value(0)).current;
  const flashTap = () =>
    Animated.sequence([
      Animated.timing(tapAnim, { toValue: 1, duration: 120, useNativeDriver: true }),
      Animated.timing(tapAnim, { toValue: 0.8, duration: 180, useNativeDriver: true }),
    ]).start();

  // ── Step 1: run image encoder once the photo is laid out ─────────────────

  const handleImageLoaded = useCallback(async () => {
    if (encodeStarted.current) return;
    encodeStarted.current = true;

    setPhase("encoding");
    setStatusMsg("ExecuTorch · Encoding image…");
    try {
      await sam2.encodeImage(photoUri);
      setPhase("selecting");
      setStatusMsg("Tap the person to segment");
    } catch (e: any) {
      setPhase("error");
      setError(e.message ?? "Encoding failed");
    }
  }, [photoUri]);

  // ── Step 2: user taps → run mask decoder ─────────────────────────────────

  const handlePhotoTap = useCallback(async (e: GestureResponderEvent) => {
    if (phase !== "selecting" && phase !== "segmented") return;

    const { locationX, locationY } = e.nativeEvent;
    const nx = locationX / imgLayout.current.width;
    const ny = locationY / imgLayout.current.height;
    setTapPoint({ x: nx, y: ny });
    flashTap();

    setPhase("decoding");
    setStatusMsg("ExecuTorch · Decoding mask…");
    try {
      const maskUri = await sam2.decodeMask(nx, ny);
      const cutout  = await sam2.applyMask(photoUri, maskUri);
      setCutoutUri(cutout);
      setPhase("segmented");
      setStatusMsg("Person segmented ✓  Tap to reselect");
    } catch (e: any) {
      setPhase("selecting");
      setStatusMsg("Mask failed — tap again");
    }
  }, [phase]);

  // ── Step 3: upload cutout + generate world ────────────────────────────────

  const handleGenerate = useCallback(async () => {
    if (!cutoutUri || phase !== "segmented") return;

    try {
      setPhase("uploading");
      setStatusMsg(`Uploading to WorldLabs…`);
      const { media_asset_id } = await api.uploadSegment(cutoutUri);

      setPhase("generating");
      setStatusMsg(`Generating "${selectedPreset.label}"…`);
      const world = await api.createWorld({
        display_name:   `${selectedPreset.label} · ${new Date().toLocaleTimeString()}`,
        input_type:     "image",
        media_asset_id,
        text_prompt:    selectedPreset.prompt,
        model_version:  "Marble 0.1-mini",
      });

      setPhase("done");
      setStatusMsg("World created!");

      // Notify dashboard via Supabase Realtime (no-ops if not configured)
      await notifyWorldCreated({ world_id: world.id, preset_id: selectedPreset.id });

      onWorldCreated?.(world.id);

    } catch (e: any) {
      setPhase("error");
      setError(e.message ?? "Generation failed");
    }
  }, [cutoutUri, phase, selectedPreset, onWorldCreated]);

  const reset = () => {
    setPhase("selecting");
    setTapPoint(null);
    setCutoutUri(null);
    setError(null);
    setStatusMsg("Tap the person to segment");
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  const isProcessing = phase === "encoding" || phase === "decoding" || phase === "uploading" || phase === "generating";
  const canGenerate  = phase === "segmented" && !!cutoutUri;

  return (
    <View style={styles.root}>

      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Segment & Place</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>SAM 2 · ExecuTorch</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!isProcessing}
      >

        {/* ── Photo + tap overlay ── */}
        <View style={styles.photoCard}>
          <Text style={styles.sectionLabel}>SOURCE PHOTO</Text>

          <View
            style={styles.photoWrap}
            onLayout={(e: LayoutChangeEvent) => {
              imgLayout.current = {
                width:  e.nativeEvent.layout.width,
                height: e.nativeEvent.layout.height,
              };
            }}
          >
            <Image
              source={{ uri: photoUri }}
              style={styles.photo}
              resizeMode="cover"
              onLoad={handleImageLoaded}
            />

            {/* Tap capture area */}
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              onPress={handlePhotoTap}
              activeOpacity={1}
              disabled={isProcessing || phase === "ready" || phase === "done"}
            />

            {/* Tap indicator dot */}
            {tapPoint && (
              <Animated.View
                style={[
                  styles.tapDot,
                  {
                    left:  tapPoint.x * imgLayout.current.width  - 14,
                    top:   tapPoint.y * imgLayout.current.height - 14,
                    transform: [{ scale: tapAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }],
                  },
                ]}
              />
            )}

            {/* Phase overlay */}
            {(phase === "encoding" || phase === "decoding") && (
              <View style={styles.photoOverlay}>
                <ActivityIndicator color={C.cyan} size="small" />
                <Text style={styles.overlayText}>
                  {phase === "encoding" ? "Encoding image…" : "Decoding mask…"}
                </Text>
              </View>
            )}

            {phase === "ready" && (
              <View style={styles.photoOverlay}>
                <ActivityIndicator color={C.textMuted} size="small" />
                <Text style={styles.overlayText}>Loading…</Text>
              </View>
            )}
          </View>

          {/* Status bar */}
          <View style={styles.statusRow}>
            {isProcessing && <ActivityIndicator color={C.cyan} size="small" style={{ marginRight: 6 }} />}
            <Text style={[
              styles.statusText,
              phase === "segmented" && { color: C.green },
              phase === "error"     && { color: C.error },
            ]}>
              {error ?? statusMsg}
            </Text>
          </View>
        </View>

        {/* ── Cutout preview ── */}
        {cutoutUri && (
          <View style={styles.cutoutCard}>
            <Text style={styles.sectionLabel}>SEGMENTED SUBJECT</Text>
            <View style={styles.cutoutWrap}>
              {/* Checkerboard background to show transparency */}
              <View style={styles.checkerboard} />
              <Image
                source={{ uri: cutoutUri }}
                style={styles.cutoutImg}
                resizeMode="contain"
              />
            </View>
            <TouchableOpacity onPress={reset} style={styles.retapBtn}>
              <Text style={styles.retapText}>Re-select subject</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── World Presets ── */}
        <View style={styles.presetsCard}>
          <Text style={styles.sectionLabel}>PLACE THEM IN A WORLD</Text>
          <Text style={styles.presetsHint}>
            Each preset sends a rich scene prompt alongside your subject to Marble
          </Text>

          <View style={styles.presetGrid}>
            {WORLD_PRESETS.map(preset => {
              const isSelected = preset.id === selectedPreset.id;
              return (
                <TouchableOpacity
                  key={preset.id}
                  style={[styles.presetBtn, isSelected && styles.presetBtnSelected]}
                  onPress={() => setSelectedPreset(preset)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.presetEmoji}>{preset.emoji}</Text>
                  <Text style={[styles.presetLabel, isSelected && { color: C.cyan }]}>
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Selected preset prompt preview */}
          <View style={styles.promptPreview}>
            <Text style={styles.promptLabel}>Marble text_prompt</Text>
            <Text style={styles.promptText}>"{selectedPreset.prompt}"</Text>
          </View>
        </View>

        {/* ── Generate button ── */}
        <TouchableOpacity
          style={[styles.generateBtn, !canGenerate && styles.generateBtnDisabled]}
          onPress={handleGenerate}
          disabled={!canGenerate}
          activeOpacity={0.85}
        >
          {phase === "uploading" || phase === "generating" ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.generateText}>
              {phase === "done" ? "✓ World Created" : `Generate in ${selectedPreset.label} →`}
            </Text>
          )}
        </TouchableOpacity>

        {/* Generate multiple worlds CTA */}
        {phase === "done" && (
          <TouchableOpacity style={styles.anotherBtn} onPress={reset}>
            <Text style={styles.anotherText}>Generate same person in another world →</Text>
          </TouchableOpacity>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.bg },
  scroll: { paddingBottom: 24 },

  // Header
  header: {
    height: 56, paddingHorizontal: 16,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  backBtn:     { padding: 4 },
  backText:    { color: C.blue, fontSize: 14 },
  headerTitle: { color: C.text, fontSize: 14, fontWeight: "600", letterSpacing: -0.3 },
  badge: {
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
    backgroundColor: "rgba(155,93,229,0.15)",
    borderWidth: 1, borderColor: "rgba(155,93,229,0.3)",
  },
  badgeText: { color: "rgba(192,132,252,0.85)", fontSize: 9, letterSpacing: 0.4 },

  // Photo section
  photoCard:  { margin: 16, marginBottom: 8 },
  sectionLabel: {
    fontSize: 9, fontWeight: "700", color: C.textMuted,
    letterSpacing: 0.08 * 10, marginBottom: 8,
  },
  photoWrap: {
    width: "100%", aspectRatio: 4 / 3,
    borderRadius: 12, overflow: "hidden",
    borderWidth: 1, borderColor: C.border,
    position: "relative",
  },
  photo: { width: "100%", height: "100%" },
  tapDot: {
    position: "absolute", width: 28, height: 28, borderRadius: 14,
    backgroundColor: "rgba(0,200,120,0.85)",
    borderWidth: 2.5, borderColor: "#fff",
    shadowColor: "#00C878", shadowRadius: 10, shadowOpacity: 0.8,
    shadowOffset: { width: 0, height: 0 },
  },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(5,11,24,0.6)",
    alignItems: "center", justifyContent: "center",
    flexDirection: "row", gap: 8,
  },
  overlayText: { color: C.textSub, fontSize: 12 },

  // Status
  statusRow: {
    flexDirection: "row", alignItems: "center",
    paddingVertical: 8, paddingHorizontal: 2,
  },
  statusText: { color: C.textSub, fontSize: 11, flex: 1 },

  // Cutout preview
  cutoutCard: { marginHorizontal: 16, marginBottom: 8 },
  cutoutWrap: {
    height: 160, borderRadius: 12, overflow: "hidden",
    borderWidth: 1, borderColor: C.border,
    backgroundColor: "rgba(255,255,255,0.03)",
    position: "relative", alignItems: "center", justifyContent: "center",
  },
  checkerboard: {
    ...StyleSheet.absoluteFillObject,
    // Simple dark checkerboard pattern to show transparency
    backgroundColor: "#1a1a1a",
    opacity: 0.6,
  },
  cutoutImg: { width: "90%", height: "90%", zIndex: 1 },
  retapBtn: { alignSelf: "flex-end", paddingVertical: 6, paddingHorizontal: 2, marginTop: 4 },
  retapText: { color: C.blue, fontSize: 11 },

  // World presets
  presetsCard: { marginHorizontal: 16, marginBottom: 12 },
  presetsHint: { fontSize: 10, color: C.textMuted, marginBottom: 12, lineHeight: 15 },

  presetGrid: {
    flexDirection: "row", flexWrap: "wrap", gap: 8,
  },
  presetBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 20, borderWidth: 1, borderColor: C.border,
    backgroundColor: C.surface,
  },
  presetBtnSelected: {
    borderColor: "rgba(0,200,255,0.45)",
    backgroundColor: "rgba(0,200,255,0.08)",
  },
  presetEmoji: { fontSize: 14 },
  presetLabel: { color: C.textSub, fontSize: 11, fontWeight: "500" },

  // Prompt preview
  promptPreview: {
    marginTop: 14, padding: 12, borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.03)",
    borderWidth: 1, borderColor: C.border,
  },
  promptLabel: { fontSize: 8, color: C.textMuted, letterSpacing: 0.5, marginBottom: 5, fontFamily: "monospace" },
  promptText:  { fontSize: 11, color: C.textSub, lineHeight: 17, fontStyle: "italic" },

  // Generate
  generateBtn: {
    marginHorizontal: 16, marginTop: 4,
    height: 50, borderRadius: 14,
    backgroundColor: C.blue,
    alignItems: "center", justifyContent: "center",
    shadowColor: C.blue, shadowRadius: 16, shadowOpacity: 0.35,
    shadowOffset: { width: 0, height: 4 },
  },
  generateBtnDisabled: {
    backgroundColor: "rgba(255,255,255,0.06)",
    shadowOpacity: 0,
  },
  generateText: { color: "#fff", fontSize: 14, fontWeight: "600", letterSpacing: -0.2 },

  anotherBtn: { marginHorizontal: 16, marginTop: 12, alignItems: "center" },
  anotherText: { color: C.blue, fontSize: 12 },
});
