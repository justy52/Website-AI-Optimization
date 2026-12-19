import type { Metadata } from "next";

import { business } from "@/domain/intake/business";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(business.origin),
  title: "Virelantic",
  description: "Website, search and AI readiness audits and ongoing optimization for U.S. small businesses.",
  openGraph: { siteName: "Virelantic", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
