/**
 * SegmentScreen — Fully automated on-device AI pipeline.
 *
 * Flow (zero manual steps):
 *   1. SSD-MobileNet auto-detects person → centre point
 *   2. SAM 2 encodes image + decodes mask → transparent cutout
 *   3. SmolLM2 auto-generates a world prompt from detected objects
 *   4. Cutout + prompt → upload → WorldLabs Marble → 3D world
 *
 * Pipeline tracker shows each step live as it progresses.
 */

import React, { useRef, useState, useCallback, useEffect } from "react";
import {
  View, Text, Image, TouchableOpacity, StyleSheet,
  ActivityIndicator, Animated, Dimensions, Platform,
  LayoutChangeEvent, TextInput, ScrollView,
} from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, sam2 as sam2Bridge } from "../lib/api";
import {
  createPipelineJob,
  updatePipelineStep as sbUpdateStep,
  finalizePipelineJob,
  uploadPipelineImage,
  PipelineStep as SbPipelineStep,
} from "../lib/supabase";
import { useExecuTorch, Detection, SceneDescription, SAM2Point, prepareMaskSource } from "../lib/execuTorchModels";

const { width: SW } = Dimensions.get("window");

const C = {
  bg:        "#F8F5F0",
  text:      "#1A1613",
  textSub:   "rgba(26,22,19,0.55)",
  textMuted: "rgba(26,22,19,0.30)",
  blue:      "#0082FB",
};

// ── Pipeline step definitions ─────────────────────────────────────────────

// SAM2 splits into two steps: encode (once per photo) and decode (per tap)
type StepId = "detect" | "clip" | "sam2-encode" | "sam2-decode" | "prompt" | "upload" | "generate";

interface PipelineStep {
  id: StepId;
  label: string;
  model: string;
  status: "pending" | "active" | "done" | "skipped" | "error";
  elapsed: number | null; // ms
}

// Labels change depending on subject vs scene mode
const makeInitialSteps = (sceneMode: boolean): PipelineStep[] => [
  { id: "detect",      label: "Objects detected",                                  model: "SSD",      status: "pending", elapsed: null },
  { id: "clip",        label: "Scene analysed",                                    model: "CLIP",     status: "pending", elapsed: null },
  { id: "sam2-encode", label: "Image encoded",                                     model: "SAM2",     status: "pending", elapsed: null },
  { id: "sam2-decode", label: sceneMode ? "Scene extracted" : "Subject segmented", model: "SAM2",     status: "pending", elapsed: null },
  { id: "prompt",      label: "World prompt",                                      model: "SmolLM2",  status: "pending", elapsed: null },
  { id: "upload",      label: "Uploaded",                                          model: "API",      status: "pending", elapsed: null },
  { id: "generate",    label: "World created",                                     model: "Marble",   status: "pending", elapsed: null },
];

const INITIAL_STEPS = makeInitialSteps(false);

type Phase =
  | "running"         // pipeline is executing
  | "manual-tap"      // needs manual tap (SSD didn't find person)
  | "review-detect"   // review detected objects before continuing
  | "review-segment"  // review cutout/mask before prompt generation
  | "review-prompt"   // review/edit prompt before upload
  | "uploading"       // user approved — uploading + generating
  | "done"
  | "error";

interface Props {
  photoUri: string;
  photoMimeType?: string | null;
  onWorldCreated?: (worldId: number) => void;
  onBack?: () => void;
}

export default function SegmentScreen({ photoUri, photoMimeType, onWorldCreated, onBack }: Props) {
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>("running");
  const [steps, setSteps] = useState<PipelineStep[]>(INITIAL_STEPS);
  const [error, setError] = useState<string | null>(null);
  const [cutoutUri, setCutoutUri] = useState<string | null>(null);
  const [generatedPrompt, setGeneratedPrompt] = useState<string | null>(null);
  const [editablePrompt, setEditablePrompt] = useState<string>("");
  const [allPrompts, setAllPrompts] = useState<string[]>([]);

  // Refs to hold pipeline artifacts across review stages
  const cutoutLocalRef = useRef<string | null>(null);
  const labelsRef = useRef<string[]>([]);
  const personCenterRef = useRef<{ cx: number; cy: number } | null>(null);

  // Track whether SAM2 image has been encoded (persists across re-renders)
  const sam2EncodedRef = useRef(false);

  // Accumulated SAM2 tap points for mask refinement (positive + negative)
  const [sam2Points, setSam2Points] = useState<SAM2Point[]>([]);
  // true = taps add positive points; false = taps add negative (subtract) points
  const [sam2PointMode, setSam2PointMode] = useState<"positive" | "negative">("positive");

  // Scene mode: invert mask so background is kept instead of subject
  const [sceneMode, setSceneMode] = useState(false);
  // CLIP scene description result
  const [sceneDesc, setSceneDesc] = useState<SceneDescription | null>(null);

  // Visual overlay state — reflects pipeline progress on the photo
  const [detections, setDetections] = useState<Detection[]>([]);
  const [maskBase64Uri, setMaskBase64Uri] = useState<string | null>(null);
  type OverlayPhase = "none" | "detections" | "mask" | "cutout";
  const [overlayPhase, setOverlayPhase] = useState<OverlayPhase>("none");

  // Overlay animation values (useNativeDriver: true — runs on native thread)
  const boxesOpacity = useRef(new Animated.Value(0)).current;
  const maskOpacity = useRef(new Animated.Value(0)).current;
  const cutoutScale = useRef(new Animated.Value(0.8)).current;
  const cutoutOpacity = useRef(new Animated.Value(0)).current;

  const {
    detectorReady, llmReady, sam2Ready, clipReady,
    detectAndLocate, generateWorldPrompts,
    describeSceneFromImage, sam2Encode, sam2Decode,
  } = useExecuTorch();

  const imgLayout = useRef({ width: 1, height: 1 });
  const pipelineStarted = useRef(false);

  // Supabase pipeline transparency
  const pipelineJobId = useRef<string | null>(null);
  const pipelineStartTime = useRef(0);

  // ── Step helpers ──────────────────────────────────────────────────────

  const updateStep = useCallback((id: StepId, update: Partial<PipelineStep>) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, ...update } : s));
  }, []);

  const time = () => Date.now();

  // ── Full automated pipeline ───────────────────────────────────────────

  const runPipeline = useCallback(async () => {
    if (pipelineStarted.current) return;
    pipelineStarted.current = true;
    pipelineStartTime.current = time();
    console.log("[Pipeline] START — detectorReady:", detectorReady, "sam2Ready:", sam2Ready, "llmReady:", llmReady, "clipReady:", clipReady);

    // ── Supabase: create job at pipeline START + upload source photo ──
    const sbSteps: SbPipelineStep[] = steps.map(s => ({
      id: s.id, label: s.label, model: s.model, status: s.status, elapsed: s.elapsed,
    }));
    createPipelineJob(sbSteps, sceneMode).then(id => {
      pipelineJobId.current = id;
      if (id) uploadPipelineImage(id, photoUri, "source");
    });

    let t0: number;
    let labels: string[] = [];

    // Step 1: SSD detect — gather labels for prompt generation + visual feedback
    updateStep("detect", { status: "active" });
    t0 = time();
    try {
      if (detectorReady) {
        // Single SSD forward pass — ExecuTorch Method is NOT thread-safe,
        // concurrent forward() calls cause InvalidState (error 2).
        const { center, detections: allDetections } = await detectAndLocate(photoUri);
        personCenterRef.current = center;

        // ── Debug: raw SSD output ──
        console.log("[Pipeline/SSD] Raw detections count:", allDetections.length);
        allDetections.forEach((d, i) => {
          console.log(`[Pipeline/SSD]   [${i}] ${d.label} ${(d.score * 100).toFixed(0)}% bbox=(${d.bbox.x1.toFixed(3)}, ${d.bbox.y1.toFixed(3)}, ${d.bbox.x2.toFixed(3)}, ${d.bbox.y2.toFixed(3)})`);
        });
        console.log("[Pipeline/SSD] Person center:", center);
        console.log("[Pipeline/SSD] imgLayout:", imgLayout.current);

        // Lowercase labels for readable LLM prompts ("person" not "PERSON")
        labels = [...new Set(allDetections.map((d: Detection) => d.label.toLowerCase()))];
        updateStep("detect", {
          status: "done",
          elapsed: time() - t0,
          label: labels.length > 0 ? `${labels.length} objects detected` : "No objects found",
        });

        // Overlay: flash detection boxes on the photo
        console.log("[Pipeline/SSD] Setting detections overlay, count:", allDetections.filter(d => d.score >= 0.4).length);
        setDetections(allDetections);
        setOverlayPhase("detections");
        Animated.timing(boxesOpacity, { toValue: 1, duration: 300, useNativeDriver: true }).start();

        sbUpdateStep(pipelineJobId.current, "detect",
          { status: "done", elapsed: time() - t0, label: `${labels.length} objects detected` },
          { detections: allDetections.filter(d => d.score >= 0.4).slice(0, 8) },
        );
      } else {
        updateStep("detect", { status: "skipped", label: "Detector loading…" });
        sbUpdateStep(pipelineJobId.current, "detect", { status: "skipped", label: "Detector loading…" });
      }
    } catch (err) {
      console.warn("[Pipeline] SSD detection error:", err);
      updateStep("detect", { status: "done", elapsed: time() - t0, label: "SSD unavailable" });
    }

    // Save detected labels for prompt generation
    labelsRef.current = labels;

    // Pause for detection review — user confirms before running SAM2 segmentation
    console.log("[Pipeline] → review-detect phase. labels found:", labels.length, "labels:", labels);
    setPhase("review-detect");
  }, [photoUri, detectorReady, detectAndLocate, sceneMode, sam2Ready, llmReady, clipReady]);

  // ── Continue after detection review — runs CLIP + SAM2 segment ──

  const handleContinueAfterDetect = useCallback(async () => {
    console.log("[Pipeline] Continue after detect — personCenter:", personCenterRef.current, "sam2Ready:", sam2Ready, "sam2Encoded:", sam2EncodedRef.current);
    setPhase("running");
    let t0: number;

    // Step 2: CLIP scene analysis
    let clipResult = sceneDesc;
    updateStep("clip", { status: "active" });
    t0 = time();
    try {
      clipResult = await describeSceneFromImage(photoUri);
      setSceneDesc(clipResult);
      const clipLabel = clipResult.confidence > 0.3
        ? `${clipResult.sceneType} (${(clipResult.confidence * 100).toFixed(0)}%)`
        : "Scene analysed";
      updateStep("clip", { status: "done", elapsed: time() - t0, label: clipLabel });
      sbUpdateStep(pipelineJobId.current, "clip",
        { status: "done", elapsed: time() - t0, label: clipLabel },
        { clip: clipResult ?? undefined },
      );
    } catch {
      updateStep("clip", { status: "skipped", label: "CLIP unavailable" });
      sbUpdateStep(pipelineJobId.current, "clip", { status: "skipped", label: "CLIP unavailable" });
    }

    // Step 3: SAM2 image encode (CoreML ANE, ~180ms, cached per photo)
    let cutoutLocal: string;
    updateStep("sam2-encode", { status: "active" });
    t0 = time();
    try {
      if (!sam2Ready) {
        updateStep("sam2-encode", { status: "skipped", label: "SAM2 not linked" });
        sbUpdateStep(pipelineJobId.current, "sam2-encode", { status: "skipped", label: "SAM2 not linked" });
      } else {
        // 1024px for SAM2 encoder input — prepareMaskSource caps at MASK_MAX_PX
        const encodeUri = await prepareMaskSource(photoUri);
        console.log("[Pipeline/SAM2] Encoding image:", encodeUri.substring(encodeUri.length - 40));
        await sam2Encode(encodeUri);
        sam2EncodedRef.current = true;
        console.log("[Pipeline/SAM2] Encode complete, sam2EncodedRef=true");
        updateStep("sam2-encode", { status: "done", elapsed: time() - t0 });
        sbUpdateStep(pipelineJobId.current, "sam2-encode", { status: "done", elapsed: time() - t0 });
      }
    } catch (e: any) {
      console.warn("[Pipeline] SAM2 encode error:", e);
      updateStep("sam2-encode", { status: "skipped", label: "Encode failed — using photo" });
    }

    // Step 4: SAM2 mask decode (~10ms, uses cached embedding)
    // Use YOLO's detected person center as initial point prompt.
    updateStep("sam2-decode", { status: "active", label: sceneMode ? "Scene extracted" : "Subject segmented" });
    t0 = time();
    try {
      if (!sam2Ready) {
        updateStep("sam2-decode", { status: "skipped", label: "SAM2 not linked — using photo" });
        sbUpdateStep(pipelineJobId.current, "sam2-decode", { status: "skipped" });
        cutoutLocal = photoUri;
      } else {
        // Build point prompts: auto-detected person center + any accumulated manual taps
        const autoPoint: SAM2Point = personCenterRef.current
          ? { x: personCenterRef.current.cx, y: personCenterRef.current.cy, label: 1 }
          : { x: 0.5, y: 0.5, label: 1 };  // centre fallback
        const allPoints: SAM2Point[] = sam2Points.length > 0 ? sam2Points : [autoPoint];
        console.log("[Pipeline/SAM2] Decode points:", JSON.stringify(allPoints));

        const maskB64 = await sam2Decode(allPoints);
        console.log("[Pipeline/SAM2] Decode result length:", maskB64?.length ?? 0);
        if (!maskB64) {
          throw new Error("SAM2 decoder returned empty mask");
        }

        // Display mask overlay for visual feedback
        setMaskBase64Uri(`data:image/png;base64,${maskB64}`);
        setOverlayPhase("mask");
        Animated.parallel([
          Animated.timing(boxesOpacity, { toValue: 0, duration: 200, useNativeDriver: true }),
          Animated.timing(maskOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
        ]).start();

        // Composite mask onto original-resolution photo via ImageMasker.swift
        // Core Image handles mask upscaling internally — no need to downscale
        cutoutLocal = await sam2Bridge.applyMask(photoUri, maskB64, sceneMode);

        setCutoutUri(cutoutLocal);
        setOverlayPhase("cutout");
        Animated.parallel([
          Animated.timing(maskOpacity, { toValue: 0.3, duration: 300, useNativeDriver: true }),
          Animated.spring(cutoutScale, { toValue: 1, friction: 6, useNativeDriver: true }),
          Animated.timing(cutoutOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
        ]).start();

        updateStep("sam2-decode", { status: "done", elapsed: time() - t0 });
        sbUpdateStep(pipelineJobId.current, "sam2-decode", { status: "done", elapsed: time() - t0 });
        uploadPipelineImage(pipelineJobId.current, cutoutLocal, "cutout");
      }
    } catch (e: any) {
      console.warn("[Pipeline] SAM2 decode error:", e);
      updateStep("sam2-decode", { status: "error" });
      sbUpdateStep(pipelineJobId.current, "sam2-decode", { status: "error" });
      setPhase("manual-tap");
      return;
    }

    // Pause for segment review
    cutoutLocalRef.current = cutoutLocal;
    setPhase("review-segment");
  }, [photoUri, sceneMode, sceneDesc, describeSceneFromImage, sam2Ready, sam2Encode, sam2Decode, sam2Points]);

  // ── Continue after segment review — runs prompt generation ─────────

  const handleContinueAfterSegment = useCallback(async () => {
    setPhase("running");
    const labels = labelsRef.current;
    let t0: number;

    // Step 5: SmolLM2 prompt generation (with curated fallback)
    let prompt = "";
    let altPrompts: string[] | undefined;
    updateStep("prompt", { status: "active" });
    t0 = time();
    try {
      const prompts = await generateWorldPrompts(
        labels,
        undefined,
        sceneDesc?.visualContext,
      );
      if (prompts.length > 0) {
        prompt = prompts[0];
        setAllPrompts(prompts);
      }
      altPrompts = prompts.length > 1 ? prompts.slice(1) : undefined;
      updateStep("prompt", { status: "done", elapsed: time() - t0 });
    } catch {
      updateStep("prompt", { status: "done", elapsed: time() - t0, label: "Curated prompts" });
    }

    setGeneratedPrompt(prompt);
    setEditablePrompt(prompt);
    sbUpdateStep(pipelineJobId.current, "prompt",
      { status: "done", elapsed: time() - t0 },
      { prompt, ...(altPrompts ? { alternativePrompts: altPrompts } : {}) },
    );

    // Pause for prompt review
    setPhase("review-prompt");
  }, [llmReady, generateWorldPrompts, sceneDesc]);

  // ── Resume pipeline after user approves review ───────────────────────

  const handleApproveAndGenerate = useCallback(async () => {
    if (!cutoutLocalRef.current) return;
    setPhase("uploading");
    const cutoutLocal = cutoutLocalRef.current;
    const prompt = editablePrompt || generatedPrompt || "A vivid 3D world";
    let t0: number;

    // Step: Upload — sends the segmented cutout PNG (transparent background),
    // NOT the original photo. This is the person-only mask for WorldLabs.
    updateStep("upload", { status: "active" });
    t0 = time();
    console.log("[Pipeline/Upload] Uploading cutout:", cutoutLocal.substring(cutoutLocal.length - 50));
    console.log("[Pipeline/Upload] Is cutout (not raw photo)?", cutoutLocal !== photoUri);
    let mediaAssetId: string;
    try {
      const { media_asset_id } = await api.uploadSegment(cutoutLocal, photoMimeType);
      mediaAssetId = media_asset_id;
      updateStep("upload", { status: "done", elapsed: time() - t0 });
      sbUpdateStep(pipelineJobId.current, "upload", { status: "done", elapsed: time() - t0 });
    } catch (e: any) {
      updateStep("upload", { status: "error" });
      sbUpdateStep(pipelineJobId.current, "upload", { status: "error" });
      finalizePipelineJob(pipelineJobId.current, null, "failed", time() - pipelineStartTime.current);
      setError(`Upload failed: ${e.message}`);
      setPhase("error");
      return;
    }

    // Step: Generate world
    updateStep("generate", { status: "active" });
    t0 = time();
    try {
      const world = await api.createWorld({
        display_name: `World · ${new Date().toLocaleTimeString()}`,
        input_type: "image",
        media_asset_id: mediaAssetId,
        text_prompt: prompt,
        model_version: "Marble 0.1-plus",
      });
      updateStep("generate", { status: "done", elapsed: time() - t0 });
      setPhase("done");

      // Overlay: fade out mask, keep cutout visible
      Animated.timing(maskOpacity, { toValue: 0, duration: 400, useNativeDriver: true }).start();

      finalizePipelineJob(pipelineJobId.current, world.id, "complete", time() - pipelineStartTime.current);
      onWorldCreated?.(world.id);
    } catch (e: any) {
      updateStep("generate", { status: "error" });
      sbUpdateStep(pipelineJobId.current, "generate", { status: "error" });
      finalizePipelineJob(pipelineJobId.current, null, "failed", time() - pipelineStartTime.current);
      setError(`Generation failed: ${e.message}`);
      setPhase("error");
    }
  }, [editablePrompt, generatedPrompt, photoMimeType, onWorldCreated]);

  // ── Re-decode with updated SAM2 tap points ────────────────────────────────
  // Called when user adds/removes a tap point in manual-tap phase.
  // Uses the cached SAM2 image embedding — no re-encoding needed (~10ms per call).

  const handleResegment = useCallback(async () => {
    console.log("[Resegment] Start — sam2Ready:", sam2Ready, "sam2Encoded:", sam2EncodedRef.current, "points:", sam2Points.length);
    if (!sam2Ready) {
      // SAM2 not linked — run full pipeline again
      pipelineStarted.current = false;
      setError(null);
      setSteps(makeInitialSteps(sceneMode));
      setPhase("running");
      setCutoutUri(null);
      setMaskBase64Uri(null);
      setOverlayPhase("none");
      boxesOpacity.setValue(0);
      maskOpacity.setValue(0);
      cutoutScale.setValue(0.8);
      cutoutOpacity.setValue(0);
      runPipeline();
      return;
    }

    setPhase("running");
    setSteps(prev => prev.map(s =>
      (s.id === "sam2-encode" || s.id === "sam2-decode" || s.id === "prompt" || s.id === "upload" || s.id === "generate")
        ? { ...s, status: "pending" as const, elapsed: null }
        : s,
    ));

    // Ensure SAM2 image is encoded before decoding
    if (!sam2EncodedRef.current) {
      updateStep("sam2-encode", { status: "active" });
      const t0enc = time();
      try {
        const encodeUri = await prepareMaskSource(photoUri);
        await sam2Encode(encodeUri);
        sam2EncodedRef.current = true;
        updateStep("sam2-encode", { status: "done", elapsed: time() - t0enc });
      } catch (e: any) {
        console.warn("[Resegment] SAM2 encode error:", e);
        updateStep("sam2-encode", { status: "error" });
        setPhase("manual-tap");
        return;
      }
    } else {
      updateStep("sam2-encode", { status: "done" });
    }

    updateStep("sam2-decode", { status: "active", label: sceneMode ? "Scene extracted" : "Subject segmented" });
    const t0 = time();
    try {
      const autoPoint: SAM2Point = personCenterRef.current
        ? { x: personCenterRef.current.cx, y: personCenterRef.current.cy, label: 1 }
        : { x: 0.5, y: 0.5, label: 1 };
      const allPoints: SAM2Point[] = sam2Points.length > 0 ? sam2Points : [autoPoint];

      const maskB64 = await sam2Decode(allPoints);
      if (!maskB64) throw new Error("SAM2 decoder returned empty mask");

      setMaskBase64Uri(`data:image/png;base64,${maskB64}`);
      // Core Image handles mask upscaling internally — use original resolution
      const cu = await sam2Bridge.applyMask(photoUri, maskB64, sceneMode);

      setCutoutUri(cu);
      setOverlayPhase("cutout");
      Animated.parallel([
        Animated.timing(maskOpacity, { toValue: 0.3, duration: 300, useNativeDriver: true }),
        Animated.spring(cutoutScale, { toValue: 1, friction: 6, useNativeDriver: true }),
        Animated.timing(cutoutOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]).start();

      updateStep("sam2-decode", { status: "done", elapsed: time() - t0 });
      sbUpdateStep(pipelineJobId.current, "sam2-decode", { status: "done", elapsed: time() - t0 });
      uploadPipelineImage(pipelineJobId.current, cu, "cutout");

      cutoutLocalRef.current = cu;
      setPhase("review-segment");
    } catch (e: any) {
      console.warn("[Resegment] SAM2 decode error:", e);
      updateStep("sam2-decode", { status: "error" });
      setPhase("manual-tap");
    }
  }, [photoUri, sceneMode, sam2Ready, sam2Encode, sam2Decode, sam2Points, runPipeline]);

  // ── Auto-start pipeline when image loads ──────────────────────────────

  const handleImageLoaded = useCallback(() => {
    console.log("[Pipeline] Image loaded, starting pipeline");
    runPipeline();
  }, [runPipeline]);

  // ── Status line ───────────────────────────────────────────────────────

  const activeStep = steps.find(s => s.status === "active");
  const statusLine = error
    ? error
    : phase === "done"
    ? "World created — check dashboard"
    : phase === "review-detect"
    ? "Review detections"
    : phase === "review-segment"
    ? "Review segmentation"
    : phase === "review-prompt"
    ? "Review & edit prompt"
    : phase === "uploading"
    ? "Generating world…"
    : phase === "manual-tap"
    ? "Tap the person to select"
    : activeStep
    ? `${activeStep.model} · ${activeStep.label}…`
    : "Starting…";

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <View style={s.root}>
      {/* Ambient blob background */}

      {/* Glass header */}
      <View style={s.headerWrap}>
        <BlurView intensity={70} tint="systemThinMaterial" style={s.headerBlur}>
          <View style={s.headerTint} />
          <View style={[s.headerContent, { paddingTop: insets.top + 8 }]}>
            <TouchableOpacity onPress={onBack} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
              <Text style={s.backText}>←</Text>
            </TouchableOpacity>
            <Text style={s.statusLine} numberOfLines={1}>
              {statusLine}
            </Text>
            {(phase === "running" || phase === "uploading") && <ActivityIndicator color={C.blue} size="small" />}
            {phase === "done" && <Text style={s.doneCheck}>✓</Text>}
            {phase === "error" && <Text style={s.errorX}>✕</Text>}
          </View>
        </BlurView>
      </View>

      {/* Photo */}
      <View
        style={s.photoWrap}
        onLayout={(e: LayoutChangeEvent) => {
          imgLayout.current = {
            width: e.nativeEvent.layout.width,
            height: e.nativeEvent.layout.height,
          };
          console.log("[Layout] Photo container size:", imgLayout.current);
        }}
      >
        <Image
          source={{ uri: photoUri }}
          style={s.photo}
          resizeMode="cover"
          onLoad={handleImageLoaded}
        />

        {/* No tap handler — SAM2 segments automatically from SSD-detected person centre */}

        {/* SSD detection bounding boxes — tappable during review-detect to pick subject */}
        {detections.length > 0 && overlayPhase === "detections" && (
          <Animated.View
            style={[StyleSheet.absoluteFill, { opacity: boxesOpacity }]}
            pointerEvents={phase === "review-detect" ? "box-none" : "none"}
          >
            {detections
              .filter(d => d.score >= 0.15)
              .slice(0, 12)
              .map((d, i) => {
                const lw = imgLayout.current.width;
                const lh = imgLayout.current.height;

                // Coords are pre-normalised (0-1) by detectAndLocate
                const x1 = d.bbox.x1 * lw;
                const y1 = d.bbox.y1 * lh;
                const bw = (d.bbox.x2 - d.bbox.x1) * lw;
                const bh = (d.bbox.y2 - d.bbox.y1) * lh;
                const isPerson = d.label.toLowerCase() === "person";
                const isSelected = personCenterRef.current != null &&
                  Math.abs(personCenterRef.current.cx - (d.bbox.x1 + d.bbox.x2) / 2) < 0.01;
                const boxColor = isSelected ? "#00C853" : isPerson ? C.blue : "rgba(0,200,255,0.7)";
                return (
                  <TouchableOpacity
                    key={i}
                    activeOpacity={0.7}
                    onPress={() => {
                      // Override person center with this detection's center
                      const cx = (d.bbox.x1 + d.bbox.x2) / 2;
                      const cy = (d.bbox.y1 + d.bbox.y2) / 2;
                      console.log(`[Box tap] Selected ${d.label} center=(${cx.toFixed(3)}, ${cy.toFixed(3)})`);
                      personCenterRef.current = { cx, cy };
                      // Force re-render to highlight selected box
                      setDetections(prev => [...prev]);
                    }}
                    style={{
                      position: "absolute", left: x1, top: y1,
                      width: Math.max(bw, 20), height: Math.max(bh, 20),
                      borderWidth: isSelected ? 3 : 2, borderColor: boxColor, borderRadius: 6,
                      backgroundColor: isSelected ? "rgba(0,200,83,0.15)"
                        : isPerson ? "rgba(0,130,251,0.12)" : "rgba(0,200,255,0.08)",
                    }}
                  >
                    <View style={{
                      position: "absolute", top: -20, left: -1,
                      backgroundColor: boxColor, borderRadius: 4,
                      paddingHorizontal: 6, paddingVertical: 2,
                    }}>
                      <Text style={{ fontSize: 10, color: "#fff", fontWeight: "700" }} numberOfLines={1}>
                        {d.label} {Math.round(d.score * 100)}%
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
          </Animated.View>
        )}

        {/* SAM2 mask overlay — green tint on segmented region */}
        {(overlayPhase === "mask" || overlayPhase === "cutout") && (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: maskOpacity }]} pointerEvents="none">
            {maskBase64Uri && (
              <Image source={{ uri: maskBase64Uri }} style={[StyleSheet.absoluteFill, { opacity: 0.4, tintColor: "#00C853" }]} resizeMode="cover" />
            )}
          </Animated.View>
        )}

        {/* Animated cutout preview — 120×120 glass card */}
        {cutoutUri && (overlayPhase === "cutout" || phase === "done") && (
          <Animated.View style={[s.cutoutOverlay, { transform: [{ scale: cutoutScale }], opacity: cutoutOpacity }]}>
            <BlurView intensity={50} tint="light" style={s.cutoutBlur}>
              <Image source={{ uri: cutoutUri }} style={s.cutoutThumb} resizeMode="contain" />
            </BlurView>
          </Animated.View>
        )}
      </View>

      <ScrollView style={s.scrollArea} contentContainerStyle={s.scrollContent} bounces={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {/* Glass pipeline card */}
      <View style={s.pipelineOuter}>
        <BlurView intensity={40} tint="systemThinMaterial" style={s.pipelineBlur}>
          <View style={s.pipelineTint} />
          <View style={s.pipelineHighlight} />
          <View style={s.pipelineContent}>
            {steps.map(step => (
              <View key={step.id} style={s.stepRow}>
                <View style={s.stepIcon}>
                  {step.status === "active" ? (
                    <ActivityIndicator color={C.blue} size={10} />
                  ) : (
                    <Text style={[
                      s.stepDot,
                      step.status === "done" && s.stepDotDone,
                      step.status === "error" && s.stepDotError,
                      step.status === "active" && s.stepDotActive,
                    ]}>
                      {step.status === "done" ? "✓" : step.status === "error" ? "✕" : step.status === "skipped" ? "–" : "○"}
                    </Text>
                  )}
                </View>
                <Text style={[s.stepModel, step.status === "active" && { color: C.blue }]} numberOfLines={1}>
                  {step.model}
                </Text>
                <Text style={[
                  s.stepLabel,
                  step.status === "active" && { color: C.text },
                  step.status === "done" && { color: C.text },
                ]}>
                  {step.label}
                </Text>
                {step.elapsed != null && (
                  <Text style={s.stepTime}>
                    {step.elapsed < 1000 ? `${step.elapsed}ms` : `${(step.elapsed / 1000).toFixed(1)}s`}
                  </Text>
                )}
              </View>
            ))}

            {/* Total elapsed time */}
            {phase === "done" && (() => {
              const totalMs = steps.reduce((sum, st) => sum + (st.elapsed ?? 0), 0);
              return (
                <View style={s.totalRow}>
                  <Text style={s.totalLabel}>Total</Text>
                  <Text style={s.totalTime}>
                    {totalMs < 1000 ? `${totalMs}ms` : `${(totalMs / 1000).toFixed(1)}s`}
                  </Text>
                </View>
              );
            })()}
          </View>
        </BlurView>
      </View>

      {/* ── Review: Detections ────────────────────────────────────── */}
      {phase === "review-detect" && (
        <View style={s.reviewCard}>
          <Text style={s.reviewTitle}>Tap a detection to select it</Text>
          {detections.filter(d => d.score >= 0.15).length > 0 ? (
            detections.filter(d => d.score >= 0.15).slice(0, 12).map((d, i) => {
              const cx = (d.bbox.x1 + d.bbox.x2) / 2;
              const isSelected = personCenterRef.current != null &&
                Math.abs(personCenterRef.current.cx - cx) < 0.01;
              return (
                <TouchableOpacity
                  key={i}
                  style={[s.reviewDetRow, isSelected && { backgroundColor: "rgba(0,200,83,0.1)", borderRadius: 6 }]}
                  onPress={() => {
                    const cy = (d.bbox.y1 + d.bbox.y2) / 2;
                    console.log(`[List tap] Selected ${d.label} center=(${cx.toFixed(3)}, ${cy.toFixed(3)})`);
                    personCenterRef.current = { cx, cy };
                    setDetections(prev => [...prev]);
                  }}
                >
                  <View style={[
                    s.reviewDetDot,
                    isSelected && { backgroundColor: "#00C853" },
                    !isSelected && d.label.toLowerCase() === "person" && { backgroundColor: C.blue },
                  ]} />
                  <Text style={s.reviewDetLabel}>
                    {d.label}{isSelected ? " ✓" : ""}
                  </Text>
                  <Text style={s.reviewDetScore}>{Math.round(d.score * 100)}%</Text>
                </TouchableOpacity>
              );
            })
          ) : (
            <Text style={s.reviewSubtext}>No objects detected — using center point</Text>
          )}
          <View style={s.reviewBtnRow}>
            <TouchableOpacity style={s.reviewRedoBtn} onPress={() => setPhase("manual-tap")}>
              <Text style={s.reviewRedoBtnText}>Select manually</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.reviewContinueBtn} onPress={handleContinueAfterDetect}>
              <Text style={s.reviewContinueBtnText}>Continue →</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── Review: Segmentation ──────────────────────────────────── */}
      {phase === "review-segment" && (
        <View style={s.reviewCard}>
          <Text style={s.reviewTitle}>Segmentation Result</Text>
          <View style={s.reviewSegRow}>
            {cutoutUri && (
              <View style={s.reviewCutoutWrap}>
                <Image source={{ uri: cutoutUri }} style={s.reviewCutout} resizeMode="contain" />
              </View>
            )}
            {sceneDesc && sceneDesc.confidence >= 0.15 && sceneDesc.sceneType !== "unknown" && (
              <View style={s.reviewClipWrap}>
                <Text style={s.reviewClipLabel}>CLIP Analysis</Text>
                <Text style={s.reviewClipScene}>
                  {sceneDesc.sceneType} · {Math.round(sceneDesc.confidence * 100)}%
                </Text>
                {sceneDesc.visualContext ? (
                  <Text style={s.reviewClipContext} numberOfLines={4}>
                    {sceneDesc.visualContext}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
          <View style={s.reviewBtnRow}>
            <TouchableOpacity style={s.reviewRedoBtn} onPress={() => {
              setCutoutUri(null);
              setMaskBase64Uri(null);
              setOverlayPhase("detections");
              maskOpacity.setValue(0);
              cutoutScale.setValue(0.8);
              cutoutOpacity.setValue(0);
              boxesOpacity.setValue(1);
              setSteps(prev => prev.map(s =>
                (s.id === "sam2-decode" || s.id === "prompt" || s.id === "upload" || s.id === "generate")
                  ? { ...s, status: "pending" as const, elapsed: null }
                  : s,
              ));
              setPhase("manual-tap");
            }}>
              <Text style={s.reviewRedoBtnText}>← Redo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.reviewContinueBtn} onPress={handleContinueAfterSegment}>
              <Text style={s.reviewContinueBtnText}>Continue →</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── Review: Prompt — selectable theme cards ────────────────── */}
      {phase === "review-prompt" && (
        <View style={s.reviewCard}>
          <Text style={s.reviewTitle}>Choose a Theme</Text>
          {sceneDesc && sceneDesc.confidence >= 0.15 && sceneDesc.sceneType !== "unknown" && (
            <View style={s.reviewClipSummary}>
              <Text style={s.reviewClipLabel}>CLIP</Text>
              <Text style={s.reviewClipScene}>
                {sceneDesc.sceneType} · {Math.round(sceneDesc.confidence * 100)}%
              </Text>
            </View>
          )}
          {/* Theme cards — tap to select, highlights active */}
          {allPrompts.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.themeScrollContent}
              style={s.themeScroll}
            >
              {allPrompts.map((p, i) => {
                const isActive = editablePrompt === p;
                return (
                  <TouchableOpacity
                    key={i}
                    activeOpacity={0.7}
                    onPress={() => setEditablePrompt(p)}
                    style={[s.themeCard, isActive && s.themeCardActive]}
                  >
                    <Text style={[s.themeCardText, isActive && s.themeCardTextActive]} numberOfLines={3}>
                      {p}
                    </Text>
                    {isActive && (
                      <View style={s.themeCardCheck}>
                        <Text style={s.themeCardCheckText}>✓</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
          {/* Editable text input for customization */}
          <Text style={s.reviewSubLabel}>Or customize</Text>
          <TextInput
            style={s.reviewPromptInput}
            value={editablePrompt}
            onChangeText={setEditablePrompt}
            multiline
            textAlignVertical="top"
            placeholder="Describe the 3D world..."
            placeholderTextColor={C.textMuted}
          />
          <TouchableOpacity style={s.reviewGenerateBtn} onPress={handleApproveAndGenerate}>
            <Text style={s.reviewGenerateBtnText}>Generate World →</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Glass prompt preview (shown during upload/generate/done) */}
      {generatedPrompt && phase !== "review-prompt" && phase !== "review-detect" && phase !== "review-segment" && (
        <View style={s.promptOuter}>
          <BlurView intensity={30} tint="light" style={s.promptBlur}>
            <View style={s.promptContent}>
              <Text style={s.promptText} numberOfLines={2}>"{generatedPrompt}"</Text>
            </View>
          </BlurView>
        </View>
      )}

      {/* Subject / Scene toggle — always visible after encode */}
      {(phase === "manual-tap" || phase === "running" || phase === "review-detect") && (
        <View style={s.modeToggleRow}>
          <TouchableOpacity
            onPress={() => { setSceneMode(false); setSteps(makeInitialSteps(false)); }}
            style={[s.modeBtn, !sceneMode && s.modeBtnActive]}
          >
            <Text style={[s.modeBtnText, !sceneMode && s.modeBtnTextActive]}>Subject</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { setSceneMode(true); setSteps(makeInitialSteps(true)); }}
            style={[s.modeBtn, sceneMode && s.modeBtnActive]}
          >
            <Text style={[s.modeBtnText, sceneMode && s.modeBtnTextActive]}>Scene</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* SAM2 point mode toolbar — shown in manual-tap phase */}
      {phase === "manual-tap" && (
        <View style={s.thresholdRow}>
          <TouchableOpacity
            style={[s.thresholdBtn, sam2PointMode === "positive" && s.thresholdBtnActive]}
            onPress={() => setSam2PointMode("positive")}
          >
            <Text style={[s.thresholdBtnText, sam2PointMode === "positive" && s.thresholdBtnTextActive]}>
              + Add
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.thresholdBtn, sam2PointMode === "negative" && s.thresholdBtnNegative]}
            onPress={() => setSam2PointMode("negative")}
          >
            <Text style={[s.thresholdBtnText, sam2PointMode === "negative" && s.thresholdBtnTextNeg]}>
              − Remove
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.thresholdBtn}
            onPress={() => { setSam2Points([]); setCutoutUri(null); }}
          >
            <Text style={s.thresholdBtnText}>↺ Reset</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resegmentBtn} onPress={handleResegment}>
            <Text style={s.resegmentBtnText}>Re-segment</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* SAM2 tap hint */}
      {phase === "manual-tap" && (
        <View style={s.tapHint}>
          <Text style={s.tapHintText}>
            {sam2Points.length === 0
              ? "Tap the person to segment them"
              : `${sam2Points.length} point${sam2Points.length > 1 ? "s" : ""} — tap Re-segment to update`
            }
          </Text>
        </View>
      )}

      {/* Error retry */}
      {phase === "error" && (
        <TouchableOpacity style={s.retryBtn} onPress={() => {
          setError(null);
          setSteps(makeInitialSteps(sceneMode));
          setPhase("running");
          setCutoutUri(null);
          setSam2Points([]);
          setSceneDesc(null);
          setDetections([]);
          setMaskBase64Uri(null);
          setOverlayPhase("none");
          boxesOpacity.setValue(0);
          maskOpacity.setValue(0);
          cutoutScale.setValue(0.8);
          cutoutOpacity.setValue(0);
          pipelineStarted.current = false;
          runPipeline();
        }}>
          <Text style={s.retryText}>Retry</Text>
        </TouchableOpacity>
      )}
        {/* Bottom spacing for tab bar */}
        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },

  // Glass header
  headerWrap: {
    overflow: "hidden",
  },
  headerBlur: {
    overflow: "hidden",
  },
  headerTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  headerContent: {
    minHeight: 88, paddingHorizontal: 20,
    flexDirection: "row", alignItems: "center", gap: 12,
  },
  backText: { color: C.blue, fontSize: 18, fontWeight: "400" },
  statusLine: {
    flex: 1, fontSize: 13, fontWeight: "500", color: C.textSub,
    letterSpacing: -0.2,
  },
  doneCheck: { color: C.text, fontSize: 14, fontWeight: "600" },
  errorX: { color: "#D93025", fontSize: 14, fontWeight: "600" },

  // Photo
  photoWrap: {
    marginHorizontal: 16, aspectRatio: 4 / 3,
    maxHeight: "40%", flexShrink: 1,
    borderRadius: 16, overflow: "hidden",
    backgroundColor: "rgba(26,22,19,0.03)",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
      default: { elevation: 4 },
    }),
  },
  photo: { width: "100%", height: "100%" },
  cutoutOverlay: {
    position: "absolute", bottom: 12, right: 12,
    width: 120, height: 120, borderRadius: 20,
    overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.3)",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
      default: { elevation: 4 },
    }),
  },
  cutoutBlur: {
    flex: 1, alignItems: "center", justifyContent: "center",
  },
  cutoutThumb: { width: 96, height: 96 },

  // Glass pipeline card
  pipelineOuter: {
    marginHorizontal: 16, marginTop: 16,
    borderRadius: 20, overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.2)",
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
  pipelineBlur: { overflow: "hidden" },
  pipelineTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  pipelineHighlight: {
    position: "absolute", top: 0, left: 0, right: 0,
    height: 0.5, backgroundColor: "rgba(255,255,255,0.3)", zIndex: 1,
  },
  pipelineContent: {
    padding: 16, gap: 10,
  },
  stepRow: {
    flexDirection: "row", alignItems: "center", gap: 8,
    height: 20,
  },
  stepIcon: { width: 16, alignItems: "center" },
  stepDot: { fontSize: 12, color: C.textMuted },
  stepDotDone: { color: C.text },
  stepDotError: { color: "#D93025" },
  stepDotActive: { color: C.blue },
  stepModel: {
    width: 64, fontSize: 11, fontWeight: "600", color: C.textMuted,
  },
  stepLabel: {
    flex: 1, fontSize: 12, color: C.textMuted,
  },
  stepTime: {
    fontSize: 10, color: C.textMuted, fontVariant: ["tabular-nums"],
  },
  totalRow: {
    flexDirection: "row", alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(26,22,19,0.08)",
    paddingTop: 8, marginTop: 4,
  },
  totalLabel: {
    flex: 1, fontSize: 12, fontWeight: "600", color: C.text,
  },
  totalTime: {
    fontSize: 11, fontWeight: "600", color: C.blue, fontVariant: ["tabular-nums"],
  },

  // Glass prompt preview
  promptOuter: {
    marginHorizontal: 16, marginTop: 12,
    borderRadius: 14, overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.15)",
  },
  promptBlur: { overflow: "hidden" },
  promptContent: {
    paddingVertical: 10, paddingHorizontal: 14,
  },
  promptText: {
    fontSize: 11, color: C.textSub, fontStyle: "italic", lineHeight: 16,
  },

  // Subject / Scene toggle
  modeToggleRow: {
    flexDirection: "row", marginHorizontal: 20, marginTop: 12,
    backgroundColor: "rgba(26,22,19,0.06)", borderRadius: 10, padding: 3, gap: 3,
  },
  modeBtn: {
    flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: "center",
  },
  modeBtnActive: { backgroundColor: C.blue },
  modeBtnText: { fontSize: 12, fontWeight: "500", color: C.textSub },
  modeBtnTextActive: { color: "#fff" },

  // Error retry
  retryBtn: {
    marginHorizontal: 20, marginTop: 16,
    height: 44, borderRadius: 22,
    backgroundColor: C.blue,
    alignItems: "center", justifyContent: "center",
    ...Platform.select({
      ios: {
        shadowColor: C.blue,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 12,
      },
      default: { elevation: 6 },
    }),
  },
  retryText: { color: "#fff", fontSize: 13, fontWeight: "600" },

  // SAM2 point mode toolbar (manual-tap phase)
  thresholdRow: {
    flexDirection: "row" as const, alignItems: "center" as const,
    marginHorizontal: 16, marginTop: 12, gap: 6,
  },
  thresholdBtn: {
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 10, borderWidth: 1, borderColor: "rgba(26,22,19,0.12)",
    backgroundColor: "rgba(26,22,19,0.04)",
  },
  thresholdBtnActive: {
    backgroundColor: C.blue, borderColor: C.blue,
  },
  thresholdBtnNegative: {
    backgroundColor: "#D93025", borderColor: "#D93025",
  },
  thresholdBtnText: {
    fontSize: 12, fontWeight: "600", color: C.textSub,
  },
  thresholdBtnTextActive: { color: "#fff" },
  thresholdBtnTextNeg:    { color: "#fff" },
  thresholdLabel: {
    fontSize: 11, color: C.textMuted, fontWeight: "600",
  },
  thresholdValue: {
    fontSize: 13, color: C.text, fontWeight: "600",
    minWidth: 28, textAlign: "center" as const,
  },
  resegmentBtn: {
    flex: 1, paddingVertical: 8, borderRadius: 10,
    backgroundColor: C.blue, alignItems: "center" as const,
  },
  resegmentBtnText: { color: "#fff", fontSize: 12, fontWeight: "600" },

  // Scroll area
  scrollArea: { flex: 1 },
  scrollContent: { paddingBottom: 0 },

  // Review cards
  reviewCard: {
    marginHorizontal: 16, marginTop: 12,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 0.5, borderColor: "rgba(26,22,19,0.08)",
    padding: 16, gap: 12,
  },
  reviewTitle: {
    fontSize: 13, fontWeight: "600", color: C.text,
    letterSpacing: -0.2,
  },
  reviewSubtext: {
    fontSize: 12, color: C.textSub,
  },
  reviewDetRow: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 8,
    paddingVertical: 4,
  },
  reviewDetDot: {
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: "rgba(0,200,255,0.7)",
  },
  reviewDetLabel: {
    flex: 1, fontSize: 13, color: C.text,
  },
  reviewDetScore: {
    fontSize: 12, color: C.textMuted, fontVariant: ["tabular-nums"] as any,
  },
  reviewSegRow: {
    flexDirection: "row" as const, gap: 12,
  },
  reviewCutoutWrap: {
    width: 120, height: 120, borderRadius: 12,
    overflow: "hidden" as const, backgroundColor: "rgba(26,22,19,0.04)",
    borderWidth: 0.5, borderColor: "rgba(26,22,19,0.08)",
  },
  reviewCutout: {
    width: "100%" as any, height: "100%" as any,
  },
  reviewClipWrap: {
    flex: 1, gap: 4,
  },
  reviewClipLabel: {
    fontSize: 10, fontWeight: "600", color: C.textMuted,
    textTransform: "uppercase" as const, letterSpacing: 0.5,
  },
  reviewClipScene: {
    fontSize: 13, fontWeight: "500", color: C.text,
  },
  reviewClipContext: {
    fontSize: 11, color: C.textSub, lineHeight: 16,
  },
  reviewClipSummary: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 8,
  },
  reviewBtnRow: {
    flexDirection: "row" as const, gap: 8,
  },
  reviewRedoBtn: {
    flex: 1, height: 40, borderRadius: 12,
    alignItems: "center" as const, justifyContent: "center" as const,
    backgroundColor: "rgba(26,22,19,0.06)",
    borderWidth: 1, borderColor: "rgba(26,22,19,0.10)",
  },
  reviewRedoBtnText: {
    fontSize: 13, fontWeight: "600", color: C.textSub,
  },
  reviewContinueBtn: {
    flex: 1, height: 40, borderRadius: 12,
    alignItems: "center" as const, justifyContent: "center" as const,
    backgroundColor: C.blue,
  },
  reviewContinueBtnText: {
    fontSize: 13, fontWeight: "600", color: "#fff",
  },
  reviewSubLabel: {
    fontSize: 11, fontWeight: "500", color: C.textMuted,
    marginBottom: -4,
  },
  reviewPromptInput: {
    borderRadius: 12, padding: 12,
    backgroundColor: "rgba(26,22,19,0.04)",
    borderWidth: 0.5, borderColor: "rgba(26,22,19,0.10)",
    fontSize: 13, color: C.text, lineHeight: 18,
    minHeight: 80,
  },
  themeScroll: {
    marginHorizontal: -16,
  },
  themeScrollContent: {
    paddingHorizontal: 16, gap: 8,
  },
  themeCard: {
    width: 200, paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "rgba(26,22,19,0.04)",
    borderWidth: 1.5, borderColor: "rgba(26,22,19,0.08)",
  },
  themeCardActive: {
    backgroundColor: "rgba(0,130,251,0.08)",
    borderColor: C.blue,
  },
  themeCardText: {
    fontSize: 12, color: C.textSub, lineHeight: 17,
  },
  themeCardTextActive: {
    color: C.text,
  },
  themeCardCheck: {
    position: "absolute" as const, top: 6, right: 8,
    width: 18, height: 18, borderRadius: 9,
    backgroundColor: C.blue,
    alignItems: "center" as const, justifyContent: "center" as const,
  },
  themeCardCheckText: {
    fontSize: 10, color: "#fff", fontWeight: "700" as const,
  },
  reviewGenerateBtn: {
    height: 44, borderRadius: 22,
    alignItems: "center" as const, justifyContent: "center" as const,
    backgroundColor: C.blue,
    ...Platform.select({
      ios: {
        shadowColor: C.blue,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 12,
      },
      default: { elevation: 6 },
    }),
  },
  reviewGenerateBtnText: {
    fontSize: 14, fontWeight: "600", color: "#fff",
  },
});
