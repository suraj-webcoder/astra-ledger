import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Astra Ledger",
    short_name: "Astra Ledger",
    description:
      "Hand-drawn TypeUI Doodle personal finance, lending notebook, budgets, goals, and offline-first Supabase sync.",
    start_url: "/",
    display: "standalone",
    background_color: "#FBF9F4",
    theme_color: "#263D5B",
    orientation: "any",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/icon.png",
        sizes: "192x192",
        type: "image/png",
      },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
