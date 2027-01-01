import type { Metadata } from "next";

// The page itself runs in the browser, so its title lives here.
export const metadata: Metadata = {
  title: "Saved places | GeoSight",
  description: "The places you saved in GeoSight, kept in this browser.",
};

export default function SavedLayout({ children }: { children: React.ReactNode }) {
  return children;
}
