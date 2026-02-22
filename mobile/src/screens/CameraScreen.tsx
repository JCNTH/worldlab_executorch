/**
 * CameraScreen — Full-screen camera with Liquid Glass capture controls.
 *
 * Glass gallery button, glass capture ring over the camera feed.
 * Permission screen has blob background + glass card.
 *
 * References:
 *   - WWDC 2025 Session 219: glass floats above content (camera feed)
 *   - Yumi .glass-btn: blur(20px), rgba(241,245,249,0.3), 0.25px border
 *   - expo-blur: https://docs.expo.dev/versions/latest/sdk/blur-view/
 */

import React, { useRef, useState, useCallback } from "react";
import {
  View, Text, TouchableOpacity, StyleSheet, Image,
  ActivityIndicator, Animated, Platform, Dimensions,
} from "react-native";
import { BlurView } from "expo-blur";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { useRayBanWatcher } from "../lib/raybanWatcher";
import { useExecuTorch, useDepthPreview, DepthQuality, Detection, normalizeImageUri } from "../lib/execuTorchModels";
import SegmentScreen from "./SegmentScreen";
import ModelSetupScreen from "./ModelSetupScreen";

const { width: SW, height: SH } = Dimensions.get("window");

const C = {
  bg:   "#0A0F1A",
  text: "#E8EDF8",
  blue: "#0082FB",
};

type Screen = "camera" | "segment";

interface Props {
  onWorldCreated?: (worldId: number) => void;
}

export default function CameraScreen({ onWorldCreated }: Props) {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [capturing, setCapturing] = useState(false);
  const [screen, setScreen] = useState<Screen>("camera");
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [capturedMimeType, setCapturedMimeType] = useState<string | null>(null);
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const { allReady } = useExecuTorch();

  // Depth preview
  const { analyzeDepth, depthResult, depthRunning } = useDepthPreview();
  const [showDepthOverlay, setShowDepthOverlay] = useState(false);

  // Live detection state
  // NOTE: Live detection via takePictureAsync was removed because each call
  // triggers the iOS camera shutter sound, causing rapid clicking noises.
  // A proper implementation would use a frame processor (react-native-vision-camera)
  // instead of repeated photo captures.
  const [liveDetections] = useState<Detection[]>([]);
  const [liveSceneType] = useState<string | null>(null);

  const proceedToSegment = useCallback((uri: string) => {
    setShowDepthOverlay(false);
    setCapturedUri(uri);
    setScreen("segment");
  }, []);

  const handleCapture = async () => {
    if (!cameraRef.current || capturing) return;

    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.92, duration: 80, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1.0,  duration: 120, useNativeDriver: true }),
    ]).start();

    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.9, base64: false });
      if (photo) {
        setCapturedUri(photo.uri);

        // Run depth analysis non-blocking — show overlay for ~1.5s then proceed
        setShowDepthOverlay(true);
        analyzeDepth(photo.uri).then(() => {
          setTimeout(() => proceedToSegment(photo.uri), 1500);
        }).catch(() => {
          proceedToSegment(photo.uri);
        });
      }
    } catch {}
    setCapturing(false);
  };

  const handlePickPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.9,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      // Normalize URI so ExecuTorch C++ models get a guaranteed file:// path.
      // Gallery picks on iOS can be ph:// or content:// which native loaders
      // cannot open directly.
      const { uri: normalizedUri } = await normalizeImageUri(asset.uri);
      setCapturedUri(normalizedUri);
      setCapturedMimeType("image/jpeg");
      setScreen("segment");
    }
  };

  useRayBanWatcher({
    enabled: screen === "camera",
    onNewPhoto: async (uri) => {
      const { uri: normalizedUri } = await normalizeImageUri(uri);
      setCapturedUri(normalizedUri);
      setScreen("segment");
    },
  });

  if (!allReady) return <ModelSetupScreen />;

  if (screen === "segment" && capturedUri) {
    return (
      <SegmentScreen
        photoUri={capturedUri}
        photoMimeType={capturedMimeType}
        onWorldCreated={(id) => { onWorldCreated?.(id); setScreen("camera"); setCapturedUri(null); setCapturedMimeType(null); }}
        onBack={() => { setScreen("camera"); setCapturedUri(null); setCapturedMimeType(null); }}
      />
    );
  }

  // Permission request — glass card + blob
  if (!permission) return <View style={s.permRoot}><ActivityIndicator color={C.blue} /></View>;
  if (!permission.granted) {
    return (
      <View style={s.permRoot}>
        <View style={s.permGlassOuter}>
          <BlurView intensity={50} tint="systemThinMaterial" style={s.permGlassBlur}>
            <View style={s.permGlassTint} />
            <View style={s.permGlassHighlight} />
            <View style={s.permGlassContent}>
              <Text style={s.permTitle}>Camera access needed</Text>
              <Text style={s.permSub}>WorldGen captures photos for 3D world generation.</Text>
              <TouchableOpacity style={s.permBtn} onPress={requestPermission}>
                <Text style={s.permBtnText}>Allow Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.pickBtnAlt} onPress={handlePickPhoto}>
                <Text style={s.pickBtnAltText}>Choose from library instead</Text>
              </TouchableOpacity>
            </View>
          </BlurView>
        </View>
      </View>
    );
  }

  const depthColor: Record<DepthQuality, string> = {
    good: "#34D399",
    low:  "#FBBF24",
    unknown: "#94A3B8",
  };

  // Build top-3 unique labels from live detections for the badge chips
  const liveTopLabels = [...new Set(liveDetections
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(d => d.label)
  )].slice(0, 3);

  return (
    <View style={s.root}>
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />

      {/* Live bounding box overlay — shown while camera is active */}
      {screen === "camera" && liveDetections.length > 0 && !showDepthOverlay && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {liveDetections
            .filter(d => d.score >= 0.45)
            .slice(0, 6)
            .map((det, i) => {
              // bbox may be normalised (0-1) or pixel coords — clamp to 0-1 range
              const { x1, y1, x2, y2 } = det.bbox;
              const isNorm = x1 <= 1 && y1 <= 1 && x2 <= 1 && y2 <= 1;
              const nx1 = isNorm ? x1 : x1 / SW;
              const ny1 = isNorm ? y1 : y1 / SH;
              const nx2 = isNorm ? x2 : x2 / SW;
              const ny2 = isNorm ? y2 : y2 / SH;
              return (
                <View
                  key={i}
                  style={[s.bbox, {
                    left:   nx1 * SW,
                    top:    ny1 * SH,
                    width:  (nx2 - nx1) * SW,
                    height: (ny2 - ny1) * SH,
                  }]}
                >
                  <View style={s.bboxLabel}>
                    <Text style={s.bboxLabelText}>
                      {det.label} {(det.score * 100).toFixed(0)}%
                    </Text>
                  </View>
                </View>
              );
            })
          }
        </View>
      )}

      {/* Scene type + label chips at bottom of viewfinder */}
      {screen === "camera" && liveTopLabels.length > 0 && !showDepthOverlay && (
        <View style={s.liveInfoRow} pointerEvents="none">
          {liveSceneType && (
            <View style={s.sceneTypeBadge}>
              <Text style={s.sceneTypeDot}>●</Text>
              <Text style={s.sceneTypeText}>{liveSceneType}</Text>
            </View>
          )}
          {liveTopLabels.map(label => (
            <View key={label} style={s.labelChip}>
              <Text style={s.labelChipText}>{label}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Depth heatmap overlay — shown briefly after capture */}
      {showDepthOverlay && capturedUri && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {/* Captured photo */}
          <Image source={{ uri: capturedUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />

          {/* Depth heatmap on top (semi-transparent) */}
          {depthResult.heatmapBase64 && (
            <Image
              source={{ uri: depthResult.heatmapBase64 }}
              style={[StyleSheet.absoluteFill, { opacity: 0.55 }]}
              resizeMode="cover"
            />
          )}

          {/* Quality badge */}
          <View style={s.depthBadge}>
            {depthRunning ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <View style={[s.depthDot, { backgroundColor: depthColor[depthResult.quality] }]} />
            )}
            <Text style={s.depthLabel}>
              {depthRunning ? "Analysing depth…" : (depthResult.label || "Depth preview")}
            </Text>
          </View>
        </View>
      )}

      {/* Glass bottom controls */}
      <View style={s.captureArea}>
        {/* Glass gallery picker */}
        <TouchableOpacity onPress={handlePickPhoto} activeOpacity={0.7} style={s.pickOuter}>
          <BlurView intensity={40} tint="dark" style={s.pickBlur}>
            <Text style={s.pickIcon}>⊞</Text>
          </BlurView>
        </TouchableOpacity>

        {/* Capture button with glass ring */}
        <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
          <TouchableOpacity
            style={s.captureBtn}
            onPress={handleCapture}
            disabled={capturing}
            activeOpacity={0.85}
          >
            <View style={s.captureInner} />
          </TouchableOpacity>
        </Animated.View>

        <View style={s.spacer} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },

  captureArea: {
    position: "absolute", bottom: 100, width: "100%",
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    paddingHorizontal: 40, gap: 32,
  },
  captureBtn: {
    width: 72, height: 72, borderRadius: 36,
    borderWidth: 2.5, borderColor: "rgba(255,255,255,0.35)",
    alignItems: "center", justifyContent: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#fff",
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
      },
      default: {},
    }),
  },
  captureInner: {
    width: 58, height: 58, borderRadius: 29,
    backgroundColor: "#fff",
  },

  // Glass gallery button
  pickOuter: {
    width: 46, height: 46, borderRadius: 23, overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.25)",
  },
  pickBlur: {
    flex: 1, alignItems: "center", justifyContent: "center",
    overflow: "hidden",
  },
  pickIcon: {
    color: "#fff", fontSize: 20,
  },
  spacer: { width: 46 },

  // Permission — glass
  permRoot: {
    flex: 1, backgroundColor: "#F8F5F0",
    alignItems: "center", justifyContent: "center", paddingHorizontal: 28,
  },
  permGlassOuter: {
    borderRadius: 24, overflow: "hidden", width: "100%",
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
  permGlassBlur: { overflow: "hidden" },
  permGlassTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  permGlassHighlight: {
    position: "absolute", top: 0, left: 0, right: 0,
    height: 0.5, backgroundColor: "rgba(255,255,255,0.35)", zIndex: 1,
  },
  permGlassContent: {
    padding: 28, alignItems: "center",
  },
  permTitle: { fontSize: 17, fontWeight: "600", color: "#1A1613", letterSpacing: -0.3, marginBottom: 6 },
  permSub:   { fontSize: 13, color: "rgba(26,22,19,0.55)", textAlign: "center", lineHeight: 19, marginBottom: 24 },
  permBtn:   {
    paddingHorizontal: 28, paddingVertical: 11, borderRadius: 22,
    backgroundColor: C.blue,
    ...Platform.select({
      ios: {
        shadowColor: C.blue,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 12,
      },
      default: { elevation: 4 },
    }),
  },
  permBtnText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  pickBtnAlt: { marginTop: 16 },
  pickBtnAltText: { color: C.blue, fontSize: 13, fontWeight: "500" },

  // Live detection bounding boxes
  bbox: {
    position: "absolute",
    borderWidth: 1.5,
    borderColor: "rgba(0,200,255,0.75)",
    borderRadius: 3,
  },
  bboxLabel: {
    position: "absolute",
    top: -18,
    left: -1,
    backgroundColor: "rgba(0,130,251,0.82)",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 3,
  },
  bboxLabelText: {
    color: "#fff",
    fontSize: 9,
    fontWeight: "600",
  },

  // Live scene type + label chips
  liveInfoRow: {
    position: "absolute",
    bottom: 170,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  sceneTypeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0,130,251,0.80)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  sceneTypeDot: {
    color: "#4DD9FF",
    fontSize: 7,
  },
  sceneTypeText: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  labelChip: {
    backgroundColor: "rgba(0,0,0,0.52)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: "rgba(255,255,255,0.22)",
  },
  labelChipText: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 10,
    fontWeight: "500",
    textTransform: "capitalize",
  },

  // Depth quality badge
  depthBadge: {
    position: "absolute", bottom: 120, alignSelf: "center",
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
  },
  depthDot: { width: 8, height: 8, borderRadius: 4 },
  depthLabel: { color: "#fff", fontSize: 13, fontWeight: "500" },
});
