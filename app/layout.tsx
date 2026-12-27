import type { Metadata } from "next";
import type { ReactNode } from "react";
import { iconLinks } from "@/lib/site-icon-server";
import { SITE_THEME_SCRIPT } from "@/lib/site-theme";
import "./globals.css";

/** The icons are the ones Leads pick in Settings > App settings > Website (cached; refreshed when a Lead saves). */
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: {
      default: "PlatyPirates | FRC Team 9181",
      template: "%s | PlatyPirates 9181",
    },
    description: "PlatyPirates — FRC Team 9181, an all-girls FIRST Robotics Competition team.",
    icons: await iconLinks("site"),
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies the saved light/dark choice before first paint (see lib/site-theme.ts). */}
        <script dangerouslySetInnerHTML={{ __html: SITE_THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600..900&family=Work+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
