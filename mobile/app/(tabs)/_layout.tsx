/**
 * Tab navigator — Camera + Dashboard.
 * Glass tab bar inspired by iOS 26 Liquid Glass.
 *
 * References:
 *   - WWDC 2025 Session 219: glass reserved for navigation layer
 *   - Expo BlurView: https://docs.expo.dev/versions/latest/sdk/blur-view/
 *   - Yumi glass CSS: blur(30px), rgba(248,250,252,0.4)
 */

import { Tabs } from "expo-router";
import { View, Text, StyleSheet, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const C = {
  blue:      "#0082FB",
  textMuted: "rgba(26,22,19,0.25)",
};

function TabIcon({ icon, label, focused }: { icon: string; label: string; focused: boolean }) {
  return (
    <View style={styles.iconWrap}>
      <Text style={[styles.icon, focused && styles.iconActive]}>{icon}</Text>
      <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const tabBarPadding = Math.max(insets.bottom, 8);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarActiveTintColor: C.blue,
        tabBarInactiveTintColor: C.textMuted,
        tabBarStyle: {
          ...styles.tabBar,
          height: 52 + tabBarPadding,
          paddingBottom: tabBarPadding,
        },
        tabBarBackground: () => (
          <View style={StyleSheet.absoluteFill}>
            <BlurView
              intensity={80}
              tint="systemChromeMaterial"
              style={StyleSheet.absoluteFill}
            />
            {/* Glass tint overlay */}
            <View style={styles.tabBarTint} />
            {/* Top edge highlight */}
            <View style={styles.tabBarHighlight} />
          </View>
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarIcon: ({ focused }) => <TabIcon icon="◉" label="Capture" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          tabBarIcon: ({ focused }) => <TabIcon icon="☰" label="Worlds" focused={focused} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    position: "absolute",
    borderTopWidth: 0,
    elevation: 0,
    backgroundColor: "transparent",
  },
  tabBarTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  tabBarHighlight: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 0.5,
    backgroundColor: "rgba(255,255,255,0.25)",
  },
  iconWrap: {
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minWidth: 64,
  },
  icon: {
    fontSize: 18,
    color: C.textMuted,
  },
  iconActive: {
    color: C.blue,
  },
  label: {
    fontSize: 9,
    fontWeight: "500",
    color: C.textMuted,
  },
  labelActive: {
    color: C.blue,
  },
});
