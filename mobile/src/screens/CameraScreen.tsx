/**
 * CameraScreen — iPhone camera capture screen.
 *
 * Flow:
 *   1. Request camera permission
 *   2. Show full-screen camera preview
 *   3. On capture → ExecuTorch preprocessing (depth estimation stub)
 *   4. Upload processed image to backend
 *   5. POST /worlds to trigger WorldLabs generation
 *   6. Navigate to WorldsScreen to watch progress
 *
 * Design: dark Meta-style UI, gradient capture button, status overlays.
 */

import React, { useRef, useState } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Dimensions, Animated,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { api, processWithExecuTorch } from "../lib/api";
import { useRayBanWatcher } from "../lib/raybanWatcher";
import SegmentScreen from "./SegmentScreen";

const { width, height } = Dimensions.get("window");

// Meta dark palette
const C = {
  bg:       "#050B18",
  text:     "#E8EAF0",
  textSub:  "rgba(232,234,240,0.65)",
  textMuted:"rgba(232,234,240,0.38)",
  blue:     "#0082FB",
  cyan:     "#00C8FF",
  purple:   "#9B5DE5",
  border:   "rgba(255,255,255,0.08)",
};

type Phase = "idle" | "processing" | "uploading" | "generating" | "done" | "error";
type Screen = "camera" | "segment";

interface Props {
  onWorldCreated?: (worldId: number) => void;
}

export default function CameraScreen({ onWorldCreated }: Props) {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [phase,     setPhase]   = useState<Phase>("idle");
  const [message,   setMsg]     = useState("");
  const [model,     setModel]   = useState<"marble-0.1-mini" | "marble-0.1-plus">("marble-0.1-mini");
  const [screen,    setScreen]  = useState<Screen>("camera");
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const ringAnim = useRef(new Animated.Value(1)).current;

  // Pulsing ring on capture button
  const pulseRing = () => {
    Animated.sequence([
      Animated.timing(ringAnim, { toValue: 1.3, duration: 150, useNativeDriver: true }),
      Animated.timing(ringAnim, { toValue: 1.0, duration: 200, useNativeDriver: true }),
    ]).start();
  };

  const handleCapture = async () => {
    if (!cameraRef.current || phase !== "idle") return;
    pulseRing();

    try {
      // 1. Take photo
      setPhase("processing"); setMsg("Capturing…");
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.9, base64: false });
      if (!photo) throw new Error("No photo captured");

      // 2. Hand off to SegmentScreen for ExecuTorch SAM 2 + world generation
      setMsg("Ready to segment…");
      setCapturedUri(photo.uri);
      setPhase("idle");
      setScreen("segment");

    } catch (err: any) {
      setPhase("error"); setMsg(err.message ?? "Something went wrong");
      setTimeout(() => { setPhase("idle"); setMsg(""); }, 3000);
    }
  };

  // ── Ray-Ban watcher — auto-open SegmentScreen on new glasses photo ───────
  useRayBanWatcher({
    enabled: screen === "camera",   // only watch when camera is active
    onNewPhoto: (uri) => {
      setCapturedUri(uri);
      setScreen("segment");
    },
  });

  // ── Show SegmentScreen after photo capture ────────────────────────────────
  if (screen === "segment" && capturedUri) {
    return (
      <SegmentScreen
        photoUri={capturedUri}
        onWorldCreated={(id) => {
          onWorldCreated?.(id);
          setScreen("camera");
          setCapturedUri(null);
        }}
        onBack={() => {
          setScreen("camera");
          setCapturedUri(null);
        }}
      />
    );
  }

  if (!permission) return <View style={styles.center}><ActivityIndicator color={C.blue} /></View>;

  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: C.bg }]}>
        <Text style={styles.permText}>Camera access needed</Text>
        <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
          <Text style={styles.permBtnText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isActive = phase !== "idle";

  return (
    <View style={styles.root}>
      {/* Full-screen camera */}
      <CameraView ref={cameraRef} style={styles.camera} facing="back" />

      {/* Status overlay */}
      {isActive && (
        <View style={styles.statusOverlay}>
          <ActivityIndicator color={C.cyan} size="small" style={{ marginRight: 8 }} />
          <Text style={styles.statusText}>{message}</Text>
        </View>
      )}

      {/* Model toggle — top right */}
      <View style={styles.modelToggle}>
        {(["marble-0.1-mini", "marble-0.1-plus"] as const).map(m => (
          <TouchableOpacity
            key={m}
            style={[styles.modelBtn, model === m && styles.modelBtnActive]}
            onPress={() => setModel(m)}
          >
            <Text style={[styles.modelBtnText, model === m && { color: C.cyan }]}>
              {m === "marble-0.1-mini" ? "Mini" : "Plus"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Capture button — bottom center */}
      <View style={styles.captureRow}>
        <Animated.View style={[styles.captureRing, { transform: [{ scale: ringAnim }] }]}>
          <TouchableOpacity
            style={[styles.captureBtn, isActive && styles.captureBtnDisabled]}
            onPress={handleCapture}
            disabled={isActive}
          >
            <View style={styles.captureInner} />
          </TouchableOpacity>
        </Animated.View>
      </View>

      {/* ExecuTorch badge */}
      <View style={styles.badge}>
        <Text style={styles.badgeText}>⚡ ExecuTorch · CoreML</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root:            { flex: 1, backgroundColor: "#050B18" },
  camera:          { flex: 1 },
  center:          { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#050B18" },

  // Status
  statusOverlay: {
    position: "absolute", top: 60, left: "10%", right: "10%",
    flexDirection: "row", alignItems: "center",
    backgroundColor: "rgba(5,11,24,0.85)",
    borderRadius: 10, borderWidth: 1, borderColor: "rgba(0,130,251,0.3)",
    padding: 12,
    shadowColor: "#0082FB", shadowRadius: 20, shadowOpacity: 0.25, shadowOffset: { width: 0, height: 0 },
  },
  statusText: { color: "#E8EAF0", fontSize: 12, flex: 1 },

  // Model toggle
  modelToggle: {
    position: "absolute", top: 54, right: 16,
    flexDirection: "row", gap: 4,
  },
  modelBtn: {
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20,
    backgroundColor: "rgba(5,11,24,0.7)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.1)",
  },
  modelBtnActive: {
    backgroundColor: "rgba(0,130,251,0.15)",
    borderColor: "rgba(0,130,251,0.4)",
  },
  modelBtnText: { color: "rgba(232,234,240,0.55)", fontSize: 10, fontWeight: "500" },

  // Capture
  captureRow: {
    position: "absolute", bottom: 50,
    width: "100%", alignItems: "center",
  },
  captureRing: {
    width: 76, height: 76, borderRadius: 38,
    borderWidth: 2.5, borderColor: "rgba(0,200,255,0.5)",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#00C8FF", shadowRadius: 16, shadowOpacity: 0.4,
    shadowOffset: { width: 0, height: 0 },
  },
  captureBtn: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: "rgba(0,130,251,0.9)",
    alignItems: "center", justifyContent: "center",
  },
  captureBtnDisabled: { backgroundColor: "rgba(255,255,255,0.1)" },
  captureInner: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: "white",
  },

  // ExecuTorch badge
  badge: {
    position: "absolute", bottom: 16, alignSelf: "center",
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12,
    backgroundColor: "rgba(155,93,229,0.15)",
    borderWidth: 1, borderColor: "rgba(155,93,229,0.3)",
  },
  badgeText: { color: "rgba(192,132,252,0.8)", fontSize: 9, letterSpacing: 0.5 },

  // Permissions
  permText: { color: "#E8EAF0", fontSize: 14, marginBottom: 16 },
  permBtn: {
    paddingHorizontal: 24, paddingVertical: 10, borderRadius: 8,
    backgroundColor: "#0082FB",
  },
  permBtnText: { color: "#fff", fontWeight: "600", fontSize: 13 },
});
