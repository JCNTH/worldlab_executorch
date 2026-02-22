/**
 * Root index — redirects to the tabs group.
 * Expo Router picks up (tabs)/index.tsx as the default tab.
 */

import { Redirect } from "expo-router";

export default function IndexRoute() {
  return <Redirect href="/(tabs)" />;
}
