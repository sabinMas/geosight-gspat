import type { MetadataRoute } from "next";

/**
 * Web app manifest, so GeoSight can be added to a phone's home screen and
 * opened full screen like an app, straight into the explorer.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GeoSight — LiDAR field scout",
    short_name: "GeoSight",
    description:
      "Scout a spot from home with bare-earth LiDAR terrain, then take the same brief into the field.",
    start_url: "/explore",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#07111D",
    theme_color: "#07111D",
    categories: ["navigation", "travel", "sports"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
