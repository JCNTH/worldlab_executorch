/**
 * ModelSetupScreen — First-launch model download with Liquid Glass.
 *
 * Animated blob background + glass progress card.
 * References:
 *   - WWDC 2025 Session 219: glass floats above content
 *   - Yumi project glass patterns
 *   - expo-blur: https://docs.expo.dev/versions/latest/sdk/blur-view/
 */

import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, Animated, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { useExecuTorch } from "../lib/execuTorchModels";

const C = {
  bg:        "#F8F5F0",
  text:      "#1A1613",
  textSub:   "rgba(26,22,19,0.55)",
  textMuted: "rgba(26,22,19,0.30)",
  blue:      "#0082FB",
};

interface RowProps {
  label: string;
  size: string;
  isReady: boolean;
  progress: number | null;
}

function ModelRow({ label, size, isReady, progress }: RowProps) {
  const status = isReady
    ? "Ready"
    : progress != null && progress > 0
      ? `${Math.round(progress * 100)}%`
      : "Waiting";

  return (
    <View style={s.row}>
      <View style={[s.rowDot, isReady && s.rowDotReady]} />
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowSize}>{size}</Text>
      <Text style={[s.rowStatus, isReady && { color: C.text }]}>
        {status}
      </Text>
    </View>
  );
}

export default function ModelSetupScreen() {
  const {
    llmReady, detectorReady, sttReady, clipReady,
    llmProgress, detectorProgress, sttProgress, clipProgress,
  } = useExecuTorch();

  const barAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const rawProgress = [
      detectorReady ? 1 : (detectorProgress ?? 0),
      sttReady      ? 1 : (sttProgress      ?? 0),
      clipReady     ? 1 : (clipProgress     ?? 0),
      llmReady      ? 1 : (llmProgress      ?? 0),
    ].reduce((a, b) => a + b, 0) / 4;

    Animated.timing(barAnim, {
      toValue: rawProgress,
      duration: 300,
      useNativeDriver: false,
    }).start();
  }, [detectorReady, sttReady, clipReady, llmReady, detectorProgress, sttProgress, clipProgress, llmProgress]);

  return (
    <View style={s.root}>
      {/* Animated blob background */}

      <View style={s.content}>
        <Text style={s.wordmark}>WorldGen</Text>

        {/* Glass card for progress */}
        <View style={s.glassOuter}>
          <BlurView intensity={50} tint="systemThinMaterial" style={s.glassBlur}>
            <View style={s.glassTint} />
            <View style={s.glassHighlight} />
            <View style={s.glassContent}>
              <Text style={s.title}>Setting up on-device AI</Text>
              <Text style={s.subtitle}>
                Models download once, then run locally.
              </Text>

              <View style={s.models}>
                <ModelRow label="SSD-MobileNet" size="~10 MB"  isReady={detectorReady} progress={detectorProgress} />
                <ModelRow label="Whisper Tiny" size="40 MB"   isReady={sttReady}      progress={sttProgress} />
                <ModelRow label="CLIP ViT"     size="~88 MB"  isReady={clipReady}     progress={clipProgress} />
                <ModelRow label="SmolLM2 135M" size="~258 MB" isReady={llmReady}      progress={llmProgress} />
              </View>

              <View style={s.barTrack}>
                <Animated.View style={[s.barFill, {
                  width: barAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                }]} />
              </View>
            </View>
          </BlurView>
        </View>

        <Text style={s.footer}>ExecuTorch · on-device inference</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, justifyContent: "center", paddingHorizontal: 24 },
  content: {},

  wordmark: { fontSize: 14, fontWeight: "600", color: C.text, letterSpacing: -0.3, marginBottom: 32, marginLeft: 4 },

  // Glass card
  glassOuter: {
    borderRadius: 24, overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.25)",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.1,
        shadowRadius: 20,
      },
      default: { elevation: 6 },
    }),
  },
  glassBlur: { overflow: "hidden" },
  glassTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  glassHighlight: {
    position: "absolute", top: 0, left: 0, right: 0,
    height: 0.5, backgroundColor: "rgba(255,255,255,0.35)", zIndex: 1,
  },
  glassContent: { padding: 24 },

  title:    { fontSize: 17, fontWeight: "600", color: C.text, letterSpacing: -0.3, marginBottom: 4 },
  subtitle: { fontSize: 12, color: C.textSub, lineHeight: 18, marginBottom: 24 },

  models: { gap: 14, marginBottom: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowDot: {
    width: 6, height: 6, borderRadius: 3,
    backgroundColor: "rgba(26,22,19,0.12)",
  },
  rowDotReady: { backgroundColor: C.blue },
  rowLabel:  { flex: 1, fontSize: 13, fontWeight: "500", color: C.text },
  rowSize:   { width: 56, fontSize: 11, color: C.textMuted, textAlign: "right" },
  rowStatus: { width: 56, fontSize: 11, color: C.textMuted, textAlign: "right", fontWeight: "500" },

  barTrack: { height: 3, backgroundColor: "rgba(26,22,19,0.06)", borderRadius: 2 },
  barFill:  { height: 3, backgroundColor: C.blue, borderRadius: 2 },

  footer: { fontSize: 10, color: C.textMuted, textAlign: "center", marginTop: 24 },
});
