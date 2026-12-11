import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "doomovie — ดูวิดีโอกับเพื่อน",
    short_name: "doomovie",
    description: "ห้องดูวิดีโอกับเพื่อนแบบซิงก์พร้อมกัน",
    lang: "th",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b1620",
    theme_color: "#0b1620",
    categories: ["entertainment", "social"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
