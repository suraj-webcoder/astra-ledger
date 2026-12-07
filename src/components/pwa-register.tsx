"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    let cancelled = false;
    const warmLoadedAssets = () => {
      if (cancelled || !navigator.serviceWorker.controller) return;
      const urls = performance.getEntriesByType("resource").map(entry => entry.name)
        .filter(name => { try { const url = new URL(name); return url.origin === location.origin && url.pathname.startsWith("/_next/static/"); } catch { return false; } });
      navigator.serviceWorker.controller.postMessage({ type: "ASTRA_CACHE_LOADED_ASSETS", urls });
    };
    const register = async () => {
      try {
        await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
        await navigator.serviceWorker.ready;
        warmLoadedAssets();
      } catch { /* Offline storage remains usable even if SW registration is unavailable. */ }
    };
    // Register after the initial page load instead of competing with hydration.
    const timer = window.setTimeout(() => void register(), 1200);
    navigator.serviceWorker.addEventListener("controllerchange", warmLoadedAssets);
    return () => { cancelled = true; clearTimeout(timer); navigator.serviceWorker.removeEventListener("controllerchange", warmLoadedAssets); };
  }, []);
  return null;
}
