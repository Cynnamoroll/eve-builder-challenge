import type { Metadata } from "next";
import "./globals.css";
import "./harbor-cards.css";
import "./captains.css";
import "./guild-shell.css";

import "./open-mat.css";
import "./port-rooms.css";
export const metadata: Metadata = {
  title: "PlaytestForge — Harbor Guild Balance Lab",
  description:
    "Evidence-driven eve balance lab for Harbor Guild: match replays, paired seed simulations, human-in-the-loop patch approval, and print-and-play PDF exports.",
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
