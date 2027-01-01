import type { Metadata } from "next";

// The page itself runs in the browser, so its title lives here.
export const metadata: Metadata = {
  title: "Demos | GeoSight",
  description: "Short guided tours of GeoSight: bare-earth LiDAR, trails and public land.",
};

export default function DemosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
