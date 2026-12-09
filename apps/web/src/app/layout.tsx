import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VibeStream - stream your AI builds, leak nothing",
  description:
    "Live streaming for AI-native developers. Client-side zero-leak capture scrubs API keys, .env files and private windows before frames leave your machine.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-base antialiased">{children}</body>
    </html>
  );
}
