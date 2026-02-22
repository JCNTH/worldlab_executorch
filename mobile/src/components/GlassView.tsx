/**
 * GlassView — iOS 26 Liquid Glass component for React Native.
 *
 * Wraps expo-blur's BlurView with glass styling:
 *   - Frosted blur background (systemThinMaterial or light tint)
 *   - Subtle border (rgba white)
 *   - Inner edge highlight (1px top)
 *   - Soft shadow for depth
 *
 * Design references:
 *   - WWDC 2025 Session 219: "Design with Liquid Glass"
 *   - Yumi project glass CSS: blur(30px) saturate(180%), rgba(248,250,252,0.4)
 *   - Callstack: https://www.callstack.com/blog/how-to-use-liquid-glass-in-react-native
 *   - Expo BlurView: https://docs.expo.dev/versions/latest/sdk/blur-view/
 */

import React from "react";
import { View, StyleSheet, Platform, ViewStyle, StyleProp } from "react-native";
import { BlurView } from "expo-blur";

interface Props {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Blur intensity (1-100). Default 60 matches iOS systemThinMaterial. */
  intensity?: number;
  /** Tint mode. Default "systemThinMaterial" for true iOS glass look. */
  tint?: "light" | "dark" | "default" | "systemThinMaterial" | "systemChromeMaterial";
  /** Show the 1px top edge highlight. Default true. */
  highlight?: boolean;
  /** Border radius. Default 24. */
  radius?: number;
}

export default function GlassView({
  children,
  style,
  intensity = 60,
  tint = "systemThinMaterial",
  highlight = true,
  radius = 24,
}: Props) {
  return (
    <View style={[styles.outer, { borderRadius: radius }, shadowStyle, style]}>
      <BlurView
        intensity={intensity}
        tint={tint}
        style={[styles.blur, { borderRadius: radius }]}
      >
        {/* Tint overlay for glass color */}
        <View style={[styles.tintOverlay, { borderRadius: radius }]} />

        {/* Inner edge highlight */}
        {highlight && (
          <View style={[styles.highlight, { borderTopLeftRadius: radius, borderTopRightRadius: radius }]} />
        )}

        {/* Content */}
        {children}
      </BlurView>
    </View>
  );
}

const shadowStyle: ViewStyle = Platform.select({
  ios: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
  },
  default: {
    elevation: 8,
  },
}) as ViewStyle;

const styles = StyleSheet.create({
  outer: {
    overflow: "hidden",
    borderWidth: 0.5,
    borderColor: "rgba(255,255,255,0.2)",
  },
  blur: {
    overflow: "hidden",
  },
  tintOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  highlight: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.30)",
    zIndex: 1,
  },
});
