import type { Metadata } from "next";
import { Geist, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { ServiceWorkerRegister } from "@/components/App/ServiceWorkerRegister";
import { WebVitalsReporter } from "@/components/App/WebVitalsReporter";
import AgentPanel from "@/components/agent-panel/AgentPanel";
import { ThemeProvider } from "@/components/Theme/ThemeProvider";
import { LeftSidebarProvider } from "@/context/LeftSidebarContext";
import { RightPanelProvider } from "@/context/RightPanelContext";
import { UserPreferencesProvider } from "@/context/UserPreferencesContext";
import { validateAgentEnv } from "@/lib/agents/agent-config";
import "cesium/Build/Cesium/Widgets/widgets.css";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  weight: ["300", "400", "500"],
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

const SITE_URL = "https://geosight-gspat.vercel.app";

export const metadata: Metadata = {
  title: "GeoSight — LiDAR field scout",
  description:
    "Scout any spot from home with bare-earth LiDAR terrain, trails, water and live conditions, then take the same brief into the field on your phone.",
  metadataBase: new URL(SITE_URL),
  alternates: {
    canonical: SITE_URL,
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: "/favicon.svg",
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "GeoSight",
    statusBarStyle: "black",
  },
  other: {
    "theme-color": "#d0e0f0",
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    title: "GeoSight — LiDAR field scout",
    description:
      "Scout any spot from home with bare-earth LiDAR terrain, trails, water and live conditions, then take the same brief into the field on your phone.",
    siteName: "GeoSight",
  },
  twitter: {
    card: "summary_large_image",
    title: "GeoSight — LiDAR field scout",
    description:
      "Scout any spot from home with bare-earth LiDAR terrain, trails, water and live conditions, then take the same brief into the field on your phone.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  validateAgentEnv();

  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geist.variable} ${jetBrainsMono.variable}`}>
        <Script id="theme-init" strategy="beforeInteractive" src="/theme-init.js" />
        {/* eslint-disable-next-line jsx-a11y/anchor-is-valid */}
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ThemeProvider>
          <UserPreferencesProvider>
            <LeftSidebarProvider>
              <RightPanelProvider>
                <WebVitalsReporter />
                <ServiceWorkerRegister />
                <AgentPanel>{children}</AgentPanel>
              </RightPanelProvider>
            </LeftSidebarProvider>
          </UserPreferencesProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
