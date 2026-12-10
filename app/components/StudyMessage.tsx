import React from "react";

export function StudyMessage({ text }: { text: string }) {
  const inline = (s: string): React.ReactNode[] =>
    s.split(/(`[^`]+`|\*\*(?:(?!\*\*).)+\*\*)/g).map((part, i) => {
      if (!part) return null;
      if (i % 2 === 0) return part;
      return part[0] === "`"
        ? <code key={i}>{part.slice(1, -1)}</code>
        : <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    });

  const renderLines = (lines: string[]) =>
    lines.map((line, i) => (
      <React.Fragment key={i}>{i > 0 && <br />}{inline(line)}</React.Fragment>
    ));

  const blocks: React.ReactNode[] = [];
  let buf: { kind: "ul" | "blockquote" | "p"; lines: string[] } | null = null;

  const flush = () => {
    if (!buf) return;
    const { kind, lines } = buf;
    buf = null;
    const key = blocks.length;
    if (kind === "ul") {
      blocks.push(<ul key={key}>{lines.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    } else if (kind === "blockquote") {
      blocks.push(<blockquote key={key}><p>{renderLines(lines)}</p></blockquote>);
    } else {
      blocks.push(<p key={key}>{renderLines(lines)}</p>);
    }
  };

  const push = (kind: "ul" | "blockquote" | "p", line: string) => {
    if (buf?.kind !== kind) {
      flush();
      buf = { kind, lines: [line] };
    } else {
      buf.lines.push(line);
    }
  };

  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,6})\s+(.+)$/);
    const b = line.match(/^\s*-\s+(.+)$/);
    const q = line.match(/^\s*>\s?(.*)$/);
    if (!line.trim()) flush();
    else if (h) {
      flush();
      blocks.push(React.createElement(`h${Math.min(6, Math.max(3, h[1].length))}`, { key: blocks.length }, inline(h[2])));
    } else if (b) push("ul", b[1]);
    else if (q) push("blockquote", q[1]);
    else push("p", line);
  }
  flush();

  return <article aria-label="Study message">{blocks}</article>;
}
