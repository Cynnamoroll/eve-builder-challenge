import React from "react";

type QuayProps = {
  seat: 1 | 2; name: string; cargo: number; coin: number;
  deck: number; hand: number; goal: number; near?: boolean;
  live?: boolean; label?: string; children?: React.ReactNode;
};

/** Each participant owns one station. Only the local hand exposes card identities. */
export function CaptainQuay({seat,name,cargo,coin,deck,hand,goal,near=false,live=false,label,children}:QuayProps) {
  return <div className={`hq-quay ${near?"hq-near":"hq-far"}`} aria-label={`${name}, ${near?"near":"far"} quay`}>
    <div className="hq-captain-line">
      <div className="hq-manifest"><small>{label ?? (near?"NEAR QUAY":"FAR QUAY")}</small><strong>{name}</strong><span>{cargo}/{goal} cargo · {coin} coin</span></div>
      <div className="hq-portrait"><img src={`/art/captains/${seat===1?"sable":"rook"}.svg`} alt={seat===1?"Captain Sable, pirate in a red scarf":"Captain Rook, bearded pirate in teal"}/></div>
      <div className="hq-stores">
        <div className="hg-deck-back" data-zone={live&&near?"deck":undefined} aria-label={`${deck} cards in draw pile`}/>
        <span>Deck <b>{deck}</b></span>
      </div>
      {!children && <div className="hq-backs" aria-label={`Concealed hand: ${hand} cards`}>{Array.from({length:Math.min(5,hand)},(_,i)=><i key={i} style={{"--i":i} as React.CSSProperties}/>)}<b>Hand {hand}</b></div>}
    </div>
    {children}
  </div>;
}

const painted = new Set(["tide_ledger","bribe_dockmaster","night_skiff","false_manifest","fog_signal","hidden_cove","customs_house","ledger_clerk","charter_broker","spice_barge","gilded_crane","harbor_convoy","harbor_chain","toll_bell","signal_lantern","patrol_cutter","iron_pier","flagship_warrant"]);
export function HarborPiece({id,name,kind}:{id:string;name:string;kind:"engine"|"action"}) {
  return <span className="hq-piece" title={name} aria-label={`${kind}: ${name}`}>
    <span aria-hidden="true" className="hq-piece-art">{painted.has(id)?<img src={`/art/cards/${id}.webp`} alt=""/>:<b>{name.split(" ").map(s=>s[0]).slice(0,2).join("")}</b>}</span>
    <span className="hq-piece-name">{name}</span>
  </span>;
}
