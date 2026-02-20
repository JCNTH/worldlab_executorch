import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { Providers } from "@/providers/Providers";

export const metadata: Metadata = {
  title: "WorldGen",
  description: "Upload a photo or describe a scene to generate an explorable 3D world.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif' }}>
        <Providers>{children}</Providers>
        {/* model-viewer web component — afterInteractive keeps <script> inside <body>, avoiding hydration mismatch */}
        <Script
          type="module"
          src="https://ajax.googleapis.com/ajax/libs/model-viewer/3.5.0/model-viewer.min.js"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
