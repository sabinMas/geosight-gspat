import type { Metadata } from "next";
import { DiscoveriesGallery } from "@/components/Discoveries/DiscoveriesGallery";
import { Footer } from "@/components/Landing/Footer";

export const metadata: Metadata = {
  title: "LiDAR discoveries — GeoSight",
  description:
    "Craters, Ice Age flood channels, fault scarps, ancient earthworks and old railroad grades, seen in bare-earth USGS LiDAR. Fly there in 3D from home.",
};

export default function DiscoveriesPage() {
  return (
    <>
      <DiscoveriesGallery />
      <Footer />
    </>
  );
}
