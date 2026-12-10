"use client";

import React from "react";
import type { ArtManifest, RecordedReplayBundle } from "./contracts";
import { DemoFilmSection } from "./DemoFilmSection";
import { HarborReplaySection, type HarborReplayViewState } from "./HarborReplaySection";
import { BalanceEvidenceSection } from "./BalanceEvidenceSection";
import { CardGallerySection } from "./CardGallerySection";
import { formatPatchSummary } from "./ui-helpers";
import { CompassIcon, LockIcon } from "./icons";
import { ChartHouse } from "./ChartHouse";
import { PortHeading } from "./PortHeading";

export interface StaticExportFiles {
  readonly pdfPath: string;
  readonly pdfFilename: string;
  readonly csvPath: string;
  readonly csvFilename: string;
}

interface ShowcaseAppProps {
  readonly bundle: RecordedReplayBundle;
  readonly artManifest: ArtManifest;
  readonly staticExports: StaticExportFiles;
}

type GuildRoomId = "table" | "film" | "evidence" | "gallery" | "exports";

const GUILD_ROOMS: ReadonlyArray<{ readonly id: GuildRoomId; readonly label: string }> = [
  { id: "table", label: "Table" },
  { id: "film", label: "Film" },
  { id: "evidence", label: "Ledger" },
  { id: "gallery", label: "Cards" },
  { id: "exports", label: "Exports" },
];

export function ShowcaseApp({ bundle, artManifest, staticExports }: ShowcaseAppProps) {
  const [activeRoom, setActiveRoom] = React.useState<GuildRoomId>("table");
  const [replayViewState, setReplayViewState] = React.useState<HarborReplayViewState>({
    version: "baseline",
    matchIdx: 0,
    turnIdx: null,
    selectedStepIdx: 0,
  });
  const logDetailsRef = React.useRef<HTMLDetailsElement | null>(null);
  const logSummaryRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const details = logDetailsRef.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  const av = bundle.approvedValidation;
  const patchSummary = formatPatchSummary(av.patch, bundle.catalog.cards);
  const activeRoomLabel =
    GUILD_ROOMS.find((room) => room.id === activeRoom)?.label ?? "Table";

  const navigateToRoom = (roomId: GuildRoomId) => {
    setActiveRoom(roomId);
    if (logDetailsRef.current) {
      logDetailsRef.current.open = false;
    }
    logSummaryRef.current?.focus();
  };

  const handleLogKeyDown = (event: React.KeyboardEvent<HTMLDetailsElement>) => {
    if (event.key === "Escape" && logDetailsRef.current?.open) {
      event.preventDefault();
      logDetailsRef.current.open = false;
      logSummaryRef.current?.focus();
    }
  };

  return (
    <div className="guild-shell" data-room={activeRoom}>
      <nav className="guild-nav guild-nav--floating" aria-label="Harbor Guild navigation">
        <details
          ref={logDetailsRef}
          className="guild-log-details"
          onKeyDown={handleLogKeyDown}
        >
          <summary ref={logSummaryRef} className="guild-log-summary">
            <span className="guild-nav-emblem" aria-hidden="true">
              <CompassIcon size={14} />
            </span>
            <span>Ship&apos;s log</span>
            <span className="guild-log-room">{activeRoomLabel}</span>
          </summary>

          <div className="guild-log-panel">
            <div className="guild-log-brand">{bundle.catalog.title}</div>
            <div className="guild-log-rooms" role="group" aria-label="Harbor Guild rooms">
              {GUILD_ROOMS.map((room) => {
                const isActive = activeRoom === room.id;
                return (
                  <button
                    key={room.id}
                    type="button"
                    id={`guild-room-btn-${room.id}`}
                    aria-current={isActive ? "page" : undefined}
                    className={isActive ? "guild-log-btn is-active" : "guild-log-btn"}
                    data-active={isActive ? "true" : "false"}
                    onClick={() => navigateToRoom(room.id)}
                  >
                    {room.label}
                  </button>
                );
              })}
            </div>
          </div>
        </details>

        <span className="guild-nav-status" role="status" aria-live="polite">
          <LockIcon size={11} aria-hidden="true" />
          <span>View only</span>
          <span className="hg-sr-only"> — {activeRoomLabel}</span>
        </span>
      </nav>

      <main
        id="guild-room-panel"
        className="guild-room"
        aria-label={`${activeRoomLabel} room`}
        data-room={activeRoom}
      >
        {activeRoom !== "table" && activeRoom !== "exports" && <PortHeading room={activeRoom} />}
        {activeRoom === "table" && (
          <HarborReplaySection
            baseCards={bundle.catalog.cards}
            winCargo={bundle.catalog.winCargo}
            maxCoin={bundle.catalog.maxCoin}
            approvedPatch={av.patch}
            baselineReplays={av.baseline.featuredReplays}
            patchedReplays={av.patched.featuredReplays}
            splitLabel={av.split.label}
            artManifest={artManifest}
            persistedState={replayViewState}
            onPersistedStateChange={setReplayViewState}
          />
        )}

        {activeRoom === "film" && <DemoFilmSection patchBadge={patchSummary} />}

        {activeRoom === "evidence" && <BalanceEvidenceSection bundle={bundle} />}

        {activeRoom === "gallery" && (
          <CardGallerySection
            baseCards={bundle.catalog.cards}
            approvedPatch={av.patch}
            artManifest={artManifest}
          />
        )}

        {activeRoom === "exports" && <ChartHouse files={staticExports} onBack={() => navigateToRoom("table")} />}
      </main>
    </div>
  );
}
