"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import type { DemoChapter } from "./contracts";
import { fmtTimecode } from "./ui-helpers";
import { AlertIcon, PauseIcon, PlayIcon, ShieldCheckIcon } from "./icons";

const VIDEO_SRC = "/demo/playtestforge-demo-web.mp4";
const POSTER_SRC = "/demo/playtestforge-poster.jpg";
const CAPTIONS_SRC = "/demo/playtestforge-captions.vtt";
const CHAPTERS_SRC = "/demo/playtestforge-chapters.json";

type RawChapter = {
  id?: string;
  title?: string;
  label?: string;
  startSec?: number;
  start?: number;
  time?: number;
  endSec?: number;
  end?: number;
  summary?: string;
  description?: string;
};

function normalizeChapters(payload: unknown): DemoChapter[] {
  const list: RawChapter[] = Array.isArray(payload)
    ? payload
    : payload &&
        typeof payload === "object" &&
        "chapters" in payload &&
        Array.isArray((payload as { chapters?: unknown }).chapters)
      ? ((payload as { chapters: RawChapter[] }).chapters ?? [])
      : [];

  return list
    .map((item, idx) => {
      const startSec =
        typeof item.startSec === "number"
          ? item.startSec
          : typeof item.start === "number"
            ? item.start
            : typeof item.time === "number"
              ? item.time
              : 0;
      const endSec =
        typeof item.endSec === "number"
          ? item.endSec
          : typeof item.end === "number"
            ? item.end
            : undefined;
      return {
        id: item.id ?? `ch-${idx + 1}`,
        title: item.title ?? item.label ?? `Chapter ${idx + 1}`,
        startSec,
        endSec,
        summary: item.summary ?? item.description,
      };
    })
    .sort((a, b) => a.startSec - b.startSec);
}

export function DemoFilmSection({ patchBadge }: { readonly patchBadge: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [availability, setAvailability] = useState<"checking" | "ready" | "pending">("checking");
  const [chapters, setChapters] = useState<DemoChapter[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    let active = true;

    async function probeStaticFilm() {
      try {
        const videoHead = await fetch(VIDEO_SRC, { method: "HEAD", cache: "no-store" });
        const contentType = videoHead.headers.get("content-type") ?? "";
        const isVideo =
          videoHead.ok &&
          (contentType.includes("video") ||
            contentType.includes("octet-stream") ||
            contentType === "");

        if (!active) return;
        if (!isVideo) {
          setAvailability("pending");
          return;
        }

        try {
          const chRes = await fetch(CHAPTERS_SRC, { cache: "no-store" });
          if (chRes.ok) {
            const json: unknown = await chRes.json();
            if (active) setChapters(normalizeChapters(json));
          }
        } catch {
          // Chapters are optional enhancement if absent
        }

        if (active) setAvailability("ready");
      } catch {
        if (active) setAvailability("pending");
      }
    }

    void probeStaticFilm();
    return () => {
      active = false;
    };
  }, []);

  const activeChapterIdx = chapters.reduce((acc, ch, idx) => {
    if (currentTime >= ch.startSec - 0.15) return idx;
    return acc;
  }, 0);

  const handleTogglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {
        // Ignore browser autoplay restrictions on programmatic calls
      });
    } else {
      el.pause();
    }
  };

  const handleJumpChapter = (startSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = startSec;
    setCurrentTime(startSec);
  };

  return (
    <section id="demo-film" className="ptf-section">
      <div className="ptf-section-header">
        <div className="ptf-section-title-row">
          <div>
            <h2 className="ptf-section-title">The Tide Ledger trial</h2>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className={`ptf-badge ${availability === "ready" ? "ptf-badge-teal" : ""}`}>
            {availability === "ready" ? "Captioned · No narration" : "Film pending"}
          </span>
          <span className="ptf-badge">
            <ShieldCheckIcon size={13} /> {patchBadge}
          </span>
        </div>
      </div>

      <div className="ptf-section-body">
        {availability === "ready" ? (
          <div className="ptf-film-grid">
            <div className="ptf-film-player-wrap">
              <video
                ref={videoRef}
                className="ptf-film-video"
                controls
                playsInline
                preload="metadata"
                poster={POSTER_SRC}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
                onError={() => setAvailability("pending")}
              >
                <source src={VIDEO_SRC} type="video/mp4" />
                <track
                  kind="captions"
                  src={CAPTIONS_SRC}
                  srcLang="en"
                  label="English Captions"
                  default
                />
              </video>

              <div className="ptf-film-controls-bar">
                <Button className="ptf-btn ptf-btn-primary ptf-btn-sm" onClick={handleTogglePlay}>
                  {isPlaying ? <PauseIcon size={12} /> : <PlayIcon size={12} />}
                  {isPlaying ? "Pause Film" : "Play Film"}
                </Button>
                <span className="ptf-mono" style={{ fontSize: "0.78rem", color: "var(--pf-ink-soft)" }}>
                  {fmtTimecode(currentTime)} / {duration > 0 ? fmtTimecode(duration) : "--:--"}
                </span>
                <span className="ptf-badge">WebVTT Captions Enabled</span>
              </div>
            </div>

            <aside className="ptf-film-chapters" aria-label="Film chapters">
              <div className="ptf-section-eyebrow" style={{ marginBottom: 6 }}>
                Chapters ({chapters.length})
              </div>
              {chapters.length > 0 ? (
                <div className="ptf-chapter-list">
                  {chapters.map((ch, idx) => (
                    <button
                      key={ch.id ?? idx}
                      type="button"
                      className="ptf-chapter-btn"
                      data-active={idx === activeChapterIdx ? "true" : undefined}
                      onClick={() => handleJumpChapter(ch.startSec)}
                    >
                      <span className="ptf-mono ptf-chapter-time">{fmtTimecode(ch.startSec)}</span>
                      <span className="ptf-chapter-copy">
                        <strong>{ch.title}</strong>
                        {ch.summary ? <span>{ch.summary}</span> : null}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--pf-ink-soft)" }}>
                  Use the video timeline and built-in English captions to inspect the balance audit.
                </p>
              )}
            </aside>
          </div>
        ) : (
          <div className="ptf-film-pending" role="status">
            <strong>{availability === "checking" ? "Opening the screening room…" : "The film is not available yet."}</strong>
            <p>While you wait, the recorded match is available at the table.</p>
          </div>
        )}
      </div>
    </section>
  );
}
