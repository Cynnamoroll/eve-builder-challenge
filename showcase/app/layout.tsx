import type { Metadata } from "next";
import "./globals.css";
import "./harbor-cards.css";
import "./captains.css";
import "./guild-shell.css";

import "./open-mat.css";
import "./port-rooms.css";
import "./chart-house.css";
export const metadata: Metadata = {
  title: "PlaytestForge: Harbor Guild — Read-Only Game Showcase",
  description:
    "Harbor Guild demonstrates PlaytestForge, a game auto-balancer built on eve. Watch recorded bot matches, inspect the evidence and download the archived print deck.",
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
