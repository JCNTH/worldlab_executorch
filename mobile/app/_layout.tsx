/**
 * Root layout — wraps all routes with ExecuTorchProvider so models
 * persist across screen navigation. Uses Stack for the root so
 * modal screens can be pushed on top of the tab navigator.
 */

import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ExecuTorchProvider } from "../src/lib/execuTorchModels";

export default function RootLayout() {
  return (
    <ExecuTorchProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </ExecuTorchProvider>
  );
}
