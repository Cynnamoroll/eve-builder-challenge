type RoomKey =
  | "film"
  | "gallery"
  | "evidence"
  | "replay"
  | "audit"
  | "patch"
  | "validation"
  | "exports";

interface RoomLabel {
  readonly location: string;
  readonly title: string;
  readonly description: string;
}

export interface PortHeadingProps {
  readonly room: string;
}

const GUILD_NAME = "Harbor Guild";

const ROOM_LABELS: Readonly<Record<RoomKey, RoomLabel>> = Object.freeze({
  film: Object.freeze({
    location: "Public Film",
    title: "The Screening Loft",
    description: "See how PlaytestForge uses simulated player data to test a change in Harbor Guild. Watch the same opening played twice, with one rule changed.",
  }),
  gallery: Object.freeze({
    location: "Card Gallery",
    title: "The Quay Gallery",
    description: "Read the cards in each guild’s deck. Switch rules to see exactly what changed.",
  }),
  evidence: Object.freeze({
    location: "Match Evidence",
    title: "The Match Ledger",
    description: "PlaytestForge is an eve game auto-balancer. Harbor Guild is its playable demo. Compare the original and revised rules on the same simulated matches, not human playtests.",
  }),
  replay: Object.freeze({
    location: "Match Replay",
    title: "The Replay Deck",
    description: "Follow a recorded match, one turn at a time.",
  }),
  audit: Object.freeze({
    location: "Local Audit",
    title: "The Captain’s Log",
    description:
      "Scout the guild matchups and look for the card behind a winning streak.",
  }),
  patch: Object.freeze({
    location: "Local Patch",
    title: "The Dry Dock",
    description:
      "Review the proposed rule change before you approve or deny a trial.",
  }),
  validation: Object.freeze({
    location: "Local Validation",
    title: "The Trial Basin",
    description:
      "Compare the original and revised rules, then see which checks passed.",
  }),
  exports: Object.freeze({
    location: "Print Exports",
    title: "The Chart House",
    description:
      "Print the revised cards or take the match ledger once the export checks pass.",
  }),
});

const FALLBACK_LABEL: RoomLabel = Object.freeze({
  location: "Port Room",
  title: "Harbor Guild",
  description: "Workspace room within the Harbor Guild.",
});

function isRoomKey(value: string): value is RoomKey {
  return Object.prototype.hasOwnProperty.call(ROOM_LABELS, value);
}

function getRoomLabel(room: string): RoomLabel {
  const key = room.trim().toLowerCase();
  return isRoomKey(key) ? ROOM_LABELS[key] : FALLBACK_LABEL;
}

export function PortHeading({ room }: PortHeadingProps) {
  const label = getRoomLabel(room);

  return (
    <header className="port-heading">
      <span className="port-kicker">{`${GUILD_NAME} · ${label.location}`}</span>
      <h1>{label.title}</h1>
      <p>{label.description}</p>
    </header>
  );
}
