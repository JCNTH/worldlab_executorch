/**
 * GlassBlob — Animated gradient blob background inspired by iOS 26 Liquid Glass.
 *
 * Creates 3 overlapping soft circles that drift slowly, producing the
 * signature organic glass-like ambient effect. Uses only Animated API
 * (no extra deps like Skia or Three.js).
 *
 * Place behind content with position: absolute. The blob provides
 * depth and atmosphere without interfering with readability.
 *
 * Design reference: Yumi project liquid-glass-blob.tsx (Three.js version),
 * simplified for React Native using layered Animated circles with blur.
 */

import React, { useEffect, useRef } from "react";
import { View, Animated, StyleSheet, Easing } from "react-native";

interface Props {
  /** Primary accent color. Default: WorldGen blue #0082FB */
  color?: string;
  /** Opacity of the blob. Default 0.12 — subtle, not distracting. */
  opacity?: number;
  /** Size of the largest circle. Default 280. */
  size?: number;
}

export default function GlassBlob({
  color = "#0082FB",
  opacity = 0.12,
  size = 280,
}: Props) {
  const drift1 = useRef(new Animated.Value(0)).current;
  const drift2 = useRef(new Animated.Value(0)).current;
  const drift3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = (anim: Animated.Value, duration: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(anim, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(anim, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ])
      );

    loop(drift1, 8000).start();
    loop(drift2, 11000).start();
    loop(drift3, 14000).start();
  }, []);

  const circle = (anim: Animated.Value, s: number, c: string, tx: number[], ty: number[]) => (
    <Animated.View
      style={[
        styles.circle,
        {
          width: s,
          height: s,
          borderRadius: s / 2,
          backgroundColor: c,
          opacity,
          transform: [
            { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: tx }) },
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: ty }) },
            { scale: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.15, 1] }) },
          ],
        },
      ]}
    />
  );

  return (
    <View style={styles.container} pointerEvents="none">
      {circle(drift1, size, color, [-30, 30], [-20, 20])}
      {circle(drift2, size * 0.75, "#00C8FF", [20, -25], [15, -30])}
      {circle(drift3, size * 0.6, "#A78BFA", [-15, 20], [25, -15])}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  circle: {
    position: "absolute",
  },
});
