import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./looks.css";
import { LOOK_BOOT } from "@/lib/looks";

const description = "Calendar, tasks, notes, weather and a morning briefing in one place.";

export const metadata: Metadata = {
  title: "Personal OS",
  description,
  applicationName: "Personal OS",
  appleWebApp: { capable: true, title: "Personal OS", statusBarStyle: "black-translucent" },
  openGraph: { type: "website", title: "Personal OS", description, siteName: "Personal OS" },
  twitter: { card: "summary_large_image", title: "Personal OS", description },
  // A private dashboard: a shared link shows a preview, search engines leave it out.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9ebef" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0d10" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // LOOK_BOOT sets the saved look and mode before paint, so React leaves these attributes alone.
    <html lang="en" data-look="classic" data-mode="auto" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: LOOK_BOOT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;700;900&family=Archivo+Narrow:wght@500;700&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
