"use client";

import { useSyncExternalStore } from "react";

/**
 * From this width a cited source opens docked beside the answer instead of in
 * the shared `Sheet`. Raised to 1280px (`xl:`) so 1024px–1279px laptops and
 * landscape tablets keep the answer column readable while viewing a source.
 */
export const SOURCE_DOCK_QUERY = "(min-width: 1280px)";

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(SOURCE_DOCK_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function snapshot() {
  return typeof window.matchMedia === "function" && window.matchMedia(SOURCE_DOCK_QUERY).matches;
}

/** False on the server and wherever `matchMedia` is missing, so those keep the drawer. */
export function useDesktopSourceDock() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
