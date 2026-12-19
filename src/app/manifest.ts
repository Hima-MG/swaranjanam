import type { MetadataRoute } from "next";

// Web app manifest (served at /manifest.webmanifest). Installing opens the
// student portal; signed-out students are sent to /login by the dashboard's guard.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "Swaraanjanam – Carnatic Music Academy",
    short_name: "Swaraanjanam",
    description: "Your Carnatic music lessons, classes, practice recordings and feedback from Swaraanjanam.",
    start_url: "/dashboard?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#fbf6ee",
    theme_color: "#7a1f2b",
    categories: ["education", "music"],
    lang: "en-IN",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "My dashboard", url: "/dashboard", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Submit a recording", url: "/dashboard/submissions#new", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
