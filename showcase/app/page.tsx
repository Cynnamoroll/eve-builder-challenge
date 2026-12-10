import React from "react";
import recordedReplayData from "../data/recorded-replay.json";
import artManifestData from "../data/art-manifest.json";
import type { ArtManifest, RecordedReplayBundle } from "./components/contracts";
import { ShowcaseApp, type StaticExportFiles } from "./components/ShowcaseApp";

const STATIC_EXPORTS: StaticExportFiles = {
  pdfPath: "/exports/harbor-guild-tide-ledger-draw-0.pdf",
  pdfFilename: "harbor-guild-tide-ledger-draw-0.pdf",
  csvPath: "/exports/harbor-guild-tide-ledger-draw-0.csv",
  csvFilename: "harbor-guild-tide-ledger-draw-0.csv",
};

export default function HomePage() {
  return (
    <ShowcaseApp
      bundle={recordedReplayData as unknown as RecordedReplayBundle}
      artManifest={artManifestData as unknown as ArtManifest}
      staticExports={STATIC_EXPORTS}
    />
  );
}
