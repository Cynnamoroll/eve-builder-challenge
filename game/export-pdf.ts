import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { loadBaseCatalog } from "./catalog.ts";
import { applyBalancePatch } from "./patch.ts";
import type {
  ArchetypeId,
  CardDefinition,
  GameCatalog,
  PairedValidationReport,
} from "../shared/contracts.ts";

export interface ExportPdfOptions {
  readonly validationReport: PairedValidationReport;
  readonly catalog?: GameCatalog;
  /** Optional directory containing `<cardId>.jpg` illustrations (defaults to `<repo>/public/art/cards`). */
  readonly artCardsDir?: string;
  /** Strictly false by default so failed validation cannot be exported as publishable. */
  readonly allowUnvalidatedPreview?: boolean;
}

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ART_CARDS_DIR = resolve(THIS_DIR, "..", "public", "art", "cards");

const ARCHETYPE_COLORS: Record<
  ArchetypeId,
  {
    header: ReturnType<typeof rgb>;
    accent: ReturnType<typeof rgb>;
    tint: ReturnType<typeof rgb>;
    label: string;
    emblem: string;
  }
> = {
  smuggler: {
    header: rgb(0.56, 0.2, 0.14),
    accent: rgb(0.91, 0.57, 0.23), // Lantern amber #E8913A
    tint: rgb(0.99, 0.97, 0.94),
    label: "SMUGGLER LINE",
    emblem: "CONTRABAND",
  },
  merchant: {
    header: rgb(0.11, 0.36, 0.31),
    accent: rgb(0.78, 0.62, 0.27),
    tint: rgb(0.96, 0.98, 0.97),
    label: "MERCHANT SYNDICATE",
    emblem: "TRADE GUILD",
  },
  dockwarden: {
    header: rgb(0.11, 0.21, 0.36),
    accent: rgb(0.17, 0.71, 0.64), // Beacon teal #2BB6A3
    tint: rgb(0.95, 0.97, 0.99),
    label: "DOCKWARDEN WATCH",
    emblem: "PORT PATROL",
  },
};

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCutMarks(page: PDFPage, x: number, y: number, w: number, h: number): void {
  const len = 6;
  const color = rgb(0.65, 0.67, 0.7);
  const corners: readonly (readonly [number, number, number, number])[] = [
    [x - len, y, x - 2, y],
    [x, y - len, x, y - 2],
    [x + w + 2, y, x + w + len, y],
    [x + w, y - len, x + w, y - 2],
    [x - len, y + h, x - 2, y + h],
    [x, y + h + 2, x, y + h + len],
    [x + w + 2, y + h, x + w + len, y + h],
    [x + w, y + h + 2, x + w, y + h + len],
  ];
  for (const [x1, y1, x2, y2] of corners) {
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color });
  }
}

/** Generate a crisp 2-page US Letter print-and-play PDF card sheet (9 cards/page, 18 cards total). */
export async function exportPrintAndPlayPdf(options: ExportPdfOptions): Promise<Uint8Array> {
  const { validationReport } = options;
  if (!validationReport.gate.exportAllowed && !options.allowUnvalidatedPreview) {
    throw new Error(
      `Refusing to export print-and-play PDF: validation gate failed (${validationReport.gate.summary})`
    );
  }

  const baseCatalog = options.catalog ?? loadBaseCatalog();
  const artDir = options.artCardsDir ?? DEFAULT_ART_CARDS_DIR;
  const { cards: patchedCards } = applyBalancePatch(validationReport.patch, baseCatalog);
  const editsByCard = new Map<string, string[]>();
  for (const edit of validationReport.patch.edits) {
    const list = editsByCard.get(edit.cardId) ?? [];
    list.push(`${edit.field}: ${edit.from} -> ${edit.to}`);
    editsByCard.set(edit.cardId, list);
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Harbor Guild Print-and-Play (${validationReport.patch.patchId})`);
  pdfDoc.setSubject("PlaytestForge Validated Print-and-Play Card Sheet");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  // Embed available 4:3 card JPG illustrations cleanly without distortion.
  const embeddedArt = new Map<string, PDFImage>();
  for (const card of patchedCards) {
    const jpgPath = join(artDir, `${card.id}.jpg`);
    if (existsSync(jpgPath)) {
      const bytes = readFileSync(jpgPath);
      embeddedArt.set(card.id, await pdfDoc.embedJpg(bytes));
    }
  }

  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 36;
  const gapX = 12;
  const gapY = 12;
  const cardW = 172;
  const cardH = 212;
  const cardsPerPage = 9;
  const totalPages = Math.ceil(patchedCards.length / cardsPerPage);

  // Put patched card(s) first on Page 1 for immediate print & video legibility.
  const orderedCards: CardDefinition[] = [...patchedCards].sort((a, b) => {
    const aPatched = editsByCard.has(a.id) ? 0 : 1;
    const bPatched = editsByCard.has(b.id) ? 0 : 1;
    return aPatched - bPatched;
  });

  const smDelta = validationReport.archetypeDeltas.smuggler;
  const smBase = validationReport.baseline.archetypeWinRates.smuggler.mean;
  const smPat = validationReport.patched.archetypeWinRates.smuggler.mean;

  for (let p = 0; p < totalPages; p += 1) {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    const pageCards = orderedCards.slice(p * cardsPerPage, (p + 1) * cardsPerPage);

    // Header bar (deep harbor #0F1823)
    page.drawRectangle({
      x: 0,
      y: pageHeight - 66,
      width: pageWidth,
      height: 66,
      color: rgb(0.06, 0.09, 0.14),
    });
    page.drawText(`HARBOR GUILD  |  Print-and-Play Deck Sheet (Page ${p + 1}/${totalPages})`, {
      x: marginX,
      y: pageHeight - 27,
      size: 13,
      font: fontBold,
      color: rgb(0.96, 0.94, 0.9),
    });
    page.drawText(
      `Patch: ${validationReport.patch.title}  |  Smuggler WR (bot policy): ${(smBase * 100).toFixed(1)}% -> ${(smPat * 100).toFixed(1)}% (${(smDelta.mean * 100).toFixed(1)} pp)`,
      {
        x: marginX,
        y: pageHeight - 43,
        size: 8.4,
        font: fontRegular,
        color: rgb(0.91, 0.78, 0.56),
      }
    );
    page.drawText(
      `Rules: First to ${baseCatalog.winCargo} Cargo wins (Turn ${baseCatalog.turnCap} cap) | +${baseCatalog.turnCoinGain} Coin & draw 1/turn | Print 2 copies of each card | ${validationReport.split.label}`,
      {
        x: marginX,
        y: pageHeight - 56,
        size: 7.4,
        font: fontRegular,
        color: rgb(0.73, 0.8, 0.87),
      }
    );

    const gridTopY = pageHeight - 80;

    for (let idx = 0; idx < pageCards.length; idx += 1) {
      const card = pageCards[idx]!;
      const col = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      const x = marginX + col * (cardW + gapX);
      const y = gridTopY - (rowIdx + 1) * cardH - rowIdx * gapY;

      const palette = ARCHETYPE_COLORS[card.archetype];
      const patchChanges = editsByCard.get(card.id);
      const isPatched = Boolean(patchChanges && patchChanges.length > 0);
      const artImage = embeddedArt.get(card.id);

      drawCutMarks(page, x, y, cardW, cardH);

      // Card body (warm parchment)
      page.drawRectangle({
        x,
        y,
        width: cardW,
        height: cardH,
        color: isPatched ? rgb(1.0, 0.98, 0.91) : palette.tint,
        borderColor: isPatched ? rgb(0.88, 0.54, 0.14) : rgb(0.22, 0.25, 0.3),
        borderWidth: isPatched ? 2.4 : 1.0,
      });

      // Guild header band
      const headerH = 28;
      page.drawRectangle({
        x: x + 1,
        y: y + cardH - headerH - 1,
        width: cardW - 2,
        height: headerH,
        color: palette.header,
      });

      page.drawText(card.name, {
        x: x + 8,
        y: y + cardH - 14,
        size: 10.2,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      page.drawText(`${palette.label}  |  ${card.type.toUpperCase()}`, {
        x: x + 8,
        y: y + cardH - 24,
        size: 6.3,
        font: fontRegular,
        color: rgb(0.93, 0.94, 0.95),
      });

      // Cost badge
      const badgeW = 26;
      const badgeH = 20;
      page.drawRectangle({
        x: x + cardW - badgeW - 6,
        y: y + cardH - headerH + 3,
        width: badgeW,
        height: badgeH,
        color: rgb(0.98, 0.87, 0.56),
        borderColor: rgb(0.35, 0.22, 0.05),
        borderWidth: 0.9,
      });
      const costStr = `${card.cost}c`;
      const costW = fontBold.widthOfTextAtSize(costStr, 9.5);
      page.drawText(costStr, {
        x: x + cardW - badgeW - 6 + (badgeW - costW) / 2,
        y: y + cardH - headerH + 9.5,
        size: 9.5,
        font: fontBold,
        color: rgb(0.16, 0.11, 0.03),
      });

      // Optional PATCHED ribbon right below header
      let topCursorY = y + cardH - headerH - 4;
      if (isPatched && patchChanges) {
        const bannerH = 16;
        page.drawRectangle({
          x: x + 7,
          y: topCursorY - bannerH,
          width: cardW - 14,
          height: bannerH,
          color: rgb(0.94, 0.65, 0.16),
        });
        page.drawText(`PATCHED: ${patchChanges.join(", ")}`, {
          x: x + 11,
          y: topCursorY - 11.5,
          size: 7.3,
          font: fontBold,
          color: rgb(0.11, 0.07, 0.02),
        });
        topCursorY -= bannerH + 4;
      }

      // Build concise stat pills
      const statPills: string[] = [];
      if (card.type === "action" && card.cargo > 0) statPills.push(`CARGO +${card.cargo}`);
      if (card.type === "engine" && card.cargo > 0) statPills.push(`+CARGO ${card.cargo}`);
      if ((card.comboBonus ?? 0) > 0) statPills.push(`COMBO +${card.comboBonus}`);
      if ((card.coinGain ?? 0) > 0) statPills.push(`COIN +${card.coinGain}`);
      if ((card.coinRefund ?? 0) > 0) statPills.push(`REFUND +${card.coinRefund}c`);
      if ((card.draw ?? 0) > 0) statPills.push(`DRAW ${card.draw}`);
      if ((card.taxCoin ?? 0) > 0) statPills.push(`TAX -${card.taxCoin}c`);
      if (card.type === "engine") statPills.push(`${card.triggersPerTurn ?? 1}x/TURN`);

      // Visual media band (uniform height across all 18 cards for consistent layout!):
      // Left: 4:3 art frame (80x60pt) when JPG exists, or crisp guild emblem plate (80x60pt).
      // Right: stacked stat pills + copy count so both art and numbers are crystal clear.
      const frameW = 80;
      const frameH = 60;
      const frameX = x + 7;
      const frameY = topCursorY - frameH - 2;

      if (artImage) {
        page.drawImage(artImage, {
          x: frameX,
          y: frameY,
          width: frameW,
          height: frameH,
        });
        page.drawRectangle({
          x: frameX,
          y: frameY,
          width: frameW,
          height: frameH,
          borderColor: rgb(0.24, 0.27, 0.32),
          borderWidth: 0.7,
        });
      } else {
        page.drawRectangle({
          x: frameX,
          y: frameY,
          width: frameW,
          height: frameH,
          color: rgb(0.1, 0.14, 0.21),
          borderColor: palette.accent,
          borderWidth: 0.9,
        });
        page.drawRectangle({
          x: frameX + 4,
          y: frameY + 4,
          width: frameW - 8,
          height: frameH - 8,
          borderColor: palette.accent,
          borderWidth: 0.4,
        });
        const embW = fontBold.widthOfTextAtSize(palette.emblem, 6.8);
        page.drawText(palette.emblem, {
          x: frameX + (frameW - embW) / 2,
          y: frameY + 34,
          size: 6.8,
          font: fontBold,
          color: palette.accent,
        });
        const tagLabel = card.tags.join(" / ").toUpperCase();
        const tagW = fontRegular.widthOfTextAtSize(tagLabel, 5.8);
        page.drawText(tagLabel, {
          x: frameX + (frameW - tagW) / 2,
          y: frameY + 21,
          size: 5.8,
          font: fontRegular,
          color: rgb(0.84, 0.88, 0.93),
        });
      }

      // Stat stack to the right of the 4:3 frame
      const statX = frameX + frameW + 6;
      const statW = cardW - (statX - x) - 7;
      let statY = frameY + frameH - 12;
      for (const pill of statPills.slice(0, 3)) {
        page.drawRectangle({
          x: statX,
          y: statY - 2,
          width: statW,
          height: 13,
          color: rgb(0.9, 0.92, 0.95),
          borderColor: rgb(0.68, 0.72, 0.78),
          borderWidth: 0.5,
        });
        page.drawText(pill, {
          x: statX + 4,
          y: statY + 1.8,
          size: 6.5,
          font: fontBold,
          color: rgb(0.11, 0.15, 0.21),
        });
        statY -= 15;
      }
      page.drawText(`Copies: ${card.copies}x | ${card.tags[0] ?? ""}`, {
        x: statX,
        y: frameY + 2,
        size: 6.1,
        font: fontRegular,
        color: rgb(0.36, 0.4, 0.46),
      });

      // Divider below media band
      let rulesCursorY = frameY - 7;
      page.drawLine({
        start: { x: x + 8, y: rulesCursorY + 2 },
        end: { x: x + cardW - 8, y: rulesCursorY + 2 },
        thickness: 0.6,
        color: rgb(0.78, 0.8, 0.84),
      });

      // Rules text (clean, spacious, legible)
      const rulesLines = wrapText(card.rulesText, fontRegular, 8.2, cardW - 18);
      for (const line of rulesLines) {
        page.drawText(line, {
          x: x + 9,
          y: rulesCursorY - 8,
          size: 8.2,
          font: fontRegular,
          color: rgb(0.08, 0.1, 0.14),
        });
        rulesCursorY -= 10.5;
      }

      // Flavor text
      if (card.flavorText) {
        const flavorLines = wrapText(`"${card.flavorText}"`, fontItalic, 6.8, cardW - 18);
        let fy = y + 18 + (flavorLines.length - 1) * 8;
        for (const fl of flavorLines) {
          page.drawText(fl, {
            x: x + 9,
            y: fy,
            size: 6.8,
            font: fontItalic,
            color: rgb(0.42, 0.45, 0.5),
          });
          fy -= 8;
        }
      }

      // Card footer
      page.drawText(`Harbor Guild v${baseCatalog.version}  |  ${card.id}`, {
        x: x + 8,
        y: y + 6,
        size: 6.0,
        font: fontRegular,
        color: rgb(0.5, 0.53, 0.58),
      });
    }

    // Page footer with wrapped honest bot-policy caveat (never clips)
    page.drawLine({
      start: { x: marginX, y: 45 },
      end: { x: pageWidth - marginX, y: 45 },
      thickness: 0.6,
      color: rgb(0.75, 0.78, 0.82),
    });
    const footerLines = wrapText(
      `Validation Gate: ${validationReport.gate.passed ? "PASSED" : "FAILED"} | ${validationReport.baseline.policyCaveat}`,
      fontRegular,
      6.5,
      pageWidth - marginX * 2
    );
    let footerY = 35;
    for (const fLine of footerLines.slice(0, 2)) {
      page.drawText(fLine, {
        x: marginX,
        y: footerY,
        size: 6.5,
        font: fontRegular,
        color: rgb(0.32, 0.36, 0.42),
      });
      footerY -= 9;
    }
    page.drawText(
      `Generated by PlaytestForge (${validationReport.validationId}) | Cut along outer crop marks. Print at 100% scale.`,
      {
        x: marginX,
        y: 13,
        size: 6.5,
        font: fontBold,
        color: rgb(0.22, 0.25, 0.3),
      }
    );
  }

  return pdfDoc.save();
}
