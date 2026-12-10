"use client";

import React from "react";

interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

export function CargoIcon({ size = 15, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <path d="M3.5 6.2L10 2.8L16.5 6.2V13.8L10 17.2L3.5 13.8V6.2Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M3.8 6.4L10 9.8L16.2 6.4" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 9.8V17" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function CoinIcon({ size = 15, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <circle cx="10" cy="10" r="7.2" stroke="currentColor" strokeWidth="1.65" />
      <circle cx="10" cy="10" r="4.3" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.8" />
      <path d="M10 7.2V12.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function DrawIcon({ size = 15, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <rect x="4" y="4.5" width="8.5" height="11.5" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8.5 4.5V3.5C8.5 2.95 8.95 2.5 9.5 2.5H15C15.55 2.5 16 2.95 16 3.5V13C16 13.55 15.55 14 15 14H12.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function ArchetypeGlyph({
  archetype,
  size = 13,
  className,
}: IconProps & { readonly archetype: "smuggler" | "merchant" | "dockwarden" }) {
  if (archetype === "smuggler") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
        <path d="M8 1.8L13.6 8L8 14.2L2.4 8L8 1.8Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="1.9" fill="currentColor" />
      </svg>
    );
  }
  if (archetype === "merchant") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
        <path d="M8 2.2V13.8M3.2 5.4H12.8M4.5 13.8H11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M3.2 5.4L1.9 9.2H4.5L3.2 5.4ZM12.8 5.4L11.5 9.2H14.1L12.8 5.4Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <path d="M8 2L13 4.2V8.2C13 11.2 10.9 13.3 8 14.3C5.1 13.3 3 11.2 3 8.2V4.2L8 2Z" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
      <path d="M8 5.2V10.5M5.8 7.6H10.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function PlayIcon({ size = 13, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <path d="M4.5 3.2L12.5 8L4.5 12.8V3.2Z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ size = 13, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <rect x="3.5" y="3" width="3.2" height="10" rx="0.8" fill="currentColor" />
      <rect x="9.3" y="3" width="3.2" height="10" rx="0.8" fill="currentColor" />
    </svg>
  );
}

export function ShieldCheckIcon({ size = 15, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <path d="M10 2.5L16.2 5.2V10.1C16.2 13.9 13.5 16.6 10 17.8C6.5 16.6 3.8 13.9 3.8 10.1V5.2L10 2.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7.1 10.1L9.1 12.1L13.1 8.1" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AlertIcon({ size = 15, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <path d="M10 3L17.4 16.2H2.6L10 3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 8V11.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="10" cy="14.1" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function LockIcon({ size = 14, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <rect x="4.5" y="9" width="11" height="8" rx="1.8" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 9V6.8C7 5.1 8.3 3.8 10 3.8C11.7 3.8 13 5.1 13 6.8V9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function DownloadIcon({ size = 14, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <path d="M10 3.5V12.5M10 12.5L6.5 9M10 12.5L13.5 9" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 15.8H16" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

export function CompassIcon({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <circle cx="10" cy="10" r="7.4" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12.9 7.1L11.2 11.2L7.1 12.9L8.8 8.8L12.9 7.1Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="10" cy="10" r="1" fill="currentColor" />
    </svg>
  );
}
