import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VibeStream | Live coding rooms",
  description:
    "Live coding with a selected-window broadcaster, local OCR masking, and a shared prompt feed.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-base antialiased">{children}</body>
    </html>
  );
}
