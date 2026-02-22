/**
 * useRayBanWatcher
 *
 * Watches the device's media library for new photos from Ray-Ban Meta glasses.
 * When a new photo is detected it calls `onNewPhoto(uri)` so the app can
 * immediately open SegmentScreen without any manual import step.
 *
 * Detection strategy:
 *   1. Request MEDIA_LIBRARY permission.
 *   2. Look for an album named "Ray-Ban Meta" or "Meta View" (firmware-dependent).
 *      Falls back to watching the entire Camera Roll if neither album exists.
 *   3. Subscribe to MediaLibrary.addChangeListener.
 *   4. On each change, query the target album sorted by creationTime DESC.
 *   5. If the newest asset's id differs from the last-seen id → it's a new photo.
 *
 * Install: npx expo install expo-media-library
 * Permissions: add NSPhotoLibraryUsageDescription in app.json/ios config
 */

import { useEffect, useRef, useCallback } from "react";
import * as MediaLibrary from "expo-media-library";

// Ray-Ban Meta stores photos in one of these album names depending on firmware.
const RAY_BAN_ALBUM_NAMES = ["Ray-Ban Meta", "Meta View", "Ray-Ban Stories"];

interface Options {
  /** Called with a `file://` URI whenever a new Ray-Ban photo is detected. */
  onNewPhoto: (uri: string) => void;
  /** Poll interval in ms (addChangeListener is the primary trigger; this is a safety net). */
  pollIntervalMs?: number;
  /** Pass false to disable the watcher entirely (e.g. when another screen is active). */
  enabled?: boolean;
}

export function useRayBanWatcher({
  onNewPhoto,
  pollIntervalMs = 10_000,
  enabled = true,
}: Options): void {
  const lastAssetId    = useRef<string | null>(null);
  const albumId        = useRef<string | null>(null);   // null = Camera Roll
  const permissionRef  = useRef<boolean>(false);

  // ── Find the Ray-Ban album once ──────────────────────────────────────────

  const findAlbum = useCallback(async (): Promise<void> => {
    for (const name of RAY_BAN_ALBUM_NAMES) {
      const album = await MediaLibrary.getAlbumAsync(name);
      if (album) {
        albumId.current = album.id;
        return;
      }
    }
    // No dedicated album found — fall back to Camera Roll (null means all assets)
    albumId.current = null;
  }, []);

  // ── Check for new assets ─────────────────────────────────────────────────

  const checkForNewAsset = useCallback(async (): Promise<void> => {
    try {
      const options: MediaLibrary.AssetsOptions = {
        first: 1,
        sortBy: [[MediaLibrary.SortBy.creationTime, false]],  // newest first
        mediaType: [MediaLibrary.MediaType.photo],
      };

      if (albumId.current !== null) {
        options.album = albumId.current;
      }

      const { assets } = await MediaLibrary.getAssetsAsync(options);

      if (assets.length === 0) return;

      const newest = assets[0];

      // First run — just record the baseline, don't fire the callback
      if (lastAssetId.current === null) {
        lastAssetId.current = newest.id;
        return;
      }

      if (newest.id !== lastAssetId.current) {
        lastAssetId.current = newest.id;
        // Resolve the full local URI (assetInfo gives us the `localUri`)
        const info = await MediaLibrary.getAssetInfoAsync(newest);
        const uri  = info.localUri ?? info.uri;
        onNewPhoto(uri);
      }
    } catch (err) {
      console.warn("[RayBanWatcher] checkForNewAsset error:", err);
    }
  }, [onNewPhoto]);

  // ── Main effect ──────────────────────────────────────────────────────────

  useEffect(() => {
    if (!enabled) return;

    let subscription: MediaLibrary.Subscription | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    async function init() {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== "granted" || cancelled) return;

      permissionRef.current = true;
      await findAlbum();
      await checkForNewAsset();  // establish baseline

      // Primary: change listener (fires on any media library mutation).
      // expo-media-library v18+ removed addChangeListener — guard it.
      if (typeof MediaLibrary.addChangeListener === "function") {
        subscription = MediaLibrary.addChangeListener(() => {
          checkForNewAsset();
        });
      }

      // Safety net: periodic poll in case the change listener misses an event
      pollTimer = setInterval(checkForNewAsset, pollIntervalMs);
    }

    init();

    return () => {
      cancelled = true;
      subscription?.remove();
      if (pollTimer !== null) clearInterval(pollTimer);
    };
  }, [enabled, findAlbum, checkForNewAsset, pollIntervalMs]);
}
