// A basket's budget snapshot as a PDF (pdf-lib): selectable, searchable
// text in JetBrains Mono (embedded and subset, from public/fonts), the Dreda
// logo (public/brand/dreda-full.png) at the top, the optional QR code as
// squares. Never an image of the page. Draws the data from
// basketReceipt.ts, nothing else.
//   A4 (the default): a 150 mm column centred on the page in readable type;
//   long snapshots continue on the next page under "<name>, continued",
//   with page numbers.
//   Receipt (80 mm): one page whose height fits the content.

import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import type { BasketReceipt, ReceiptLine } from './basketReceipt';

// ---- Shared with the HTML view (src/widgets/Receipt) ----

/** The Dreda logo printed at the top (dark text, for white paper). */
export const RECEIPT_LOGO_SRC = '/brand/dreda-full.png';

/** The QR code's dark modules as one path on a size x size grid. */
export function qrPath(text: string): { size: number; d: string } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  let d = '';
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (qr.modules.get(row, col)) d += `M${col} ${row}h1v1h-1z`;
    }
  }
  return { size, d };
}

// ---- Page geometry (points; 1 mm = 2.835 pt) ----

const MM = 72 / 25.4;
const RECEIPT_WIDTH = 80 * MM;
const RECEIPT_MARGIN = 5 * MM;
const A4 = { width: 595.28, height: 841.89, column: 150 * MM, top: 18 * MM, bottom: 18 * MM };

const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.82, 0.82, 0.82);
// Over plan: dark red (#9f1239), always with the word "over".
const OVER = rgb(0.624, 0.071, 0.224);

/** Type sizes: the 80 mm roll is small print; A4 is meant to be read at a glance. */
const SIZES = {
  receipt: { body: 8, small: 6.5, title: 9, name: 11, total: 9, logo: 18, pad: 3 },
  a4: { body: 11, small: 8.5, title: 12, name: 17, total: 12.5, logo: 30, pad: 5 },
};
const LEAD = 1.4;

interface Assets {
  regular: PDFFont;
  bold: PDFFont;
  logo: PDFImage;
}

/** One horizontal slice of the snapshot: its height and how to draw it at `top`. */
interface Block {
  height: number;
  draw: (page: PDFPage, x: number, top: number) => void;
}

// ---- Fonts and logo (fetched once, kept for the session and the service worker cache) ----

export type ReceiptAssetBytes = [regular: ArrayBuffer | Uint8Array, bold: ArrayBuffer | Uint8Array, logo: ArrayBuffer | Uint8Array];

let assetBytes: Promise<ReceiptAssetBytes> | null = null;

export function loadReceiptAssets(): Promise<ReceiptAssetBytes> {
  if (!assetBytes) {
    const get = (path: string) =>
      fetch(path).then((r) => {
        if (!r.ok) throw new Error('The snapshot fonts or logo could not be loaded.');
        return r.arrayBuffer();
      });
    assetBytes = Promise.all([get('/fonts/JetBrainsMono-Regular.ttf'), get('/fonts/JetBrainsMono-Bold.ttf'), get(RECEIPT_LOGO_SRC)]).catch((e) => {
      assetBytes = null;
      throw e;
    });
  }
  return assetBytes;
}

// ---- Text helpers ----

/** Word wrap to `width`; a word longer than the line is broken. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      let rest = word;
      while (!fits(rest)) {
        let n = rest.length - 1;
        while (n > 1 && !fits(rest.slice(0, n))) n--;
        out.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

type Size = (typeof SIZES)['a4'];

/**
 * The drawing pieces both layouts share (the basket snapshot and the debt
 * statements): centred lines, dashed rules, label and value rows, small
 * uppercase labels, blank space. Each call adds blocks to `blocks`.
 */
function kit(assets: Assets, width: number, SIZE: Size) {
  const { regular, bold } = assets;
  const blocks: Block[] = [];
  const lineH = (size: number) => size * LEAD;
  const right = (page: PDFPage, text: string, xRight: number, baseline: number, font: PDFFont, size: number, color = BLACK) =>
    page.drawText(text, { x: xRight - font.widthOfTextAtSize(text, size), y: baseline, size, font, color });
  const space = (h: number) => blocks.push({ height: h, draw: () => {} });

  function centred(text: string, font: PDFFont, size: number, color = BLACK) {
    for (const line of wrap(text, font, size, width)) {
      blocks.push({
        height: lineH(size),
        draw: (page, x, top) => page.drawText(line, { x: x + (width - font.widthOfTextAtSize(line, size)) / 2, y: top - size, size, font, color }),
      });
    }
  }
  function dashed() {
    const h = SIZE.pad * 3;
    blocks.push({
      height: h,
      draw: (page, x, top) => page.drawLine({ start: { x, y: top - h / 2 }, end: { x: x + width, y: top - h / 2 }, thickness: 0.6, color: BLACK, dashArray: [2.5, 2] }),
    });
  }
  /** Label left (wrapping), value right (never wrapping). */
  function row(line: ReceiptLine, font = regular, size = SIZE.body) {
    const valueW = font.widthOfTextAtSize(line.value, size);
    const labels = wrap(line.label, font, size, Math.max(width - valueW - 8, width * 0.35));
    blocks.push({
      height: labels.length * lineH(size),
      draw: (page, x, top) => {
        labels.forEach((l, i) => page.drawText(l, { x, y: top - size - i * lineH(size), size, font, color: BLACK }));
        right(page, line.value, x + width, top - size, font, size);
      },
    });
  }
  function label(text: string) {
    blocks.push({ height: lineH(SIZE.small) + 2, draw: (page, x, top) => page.drawText(text.toUpperCase(), { x, y: top - SIZE.small, size: SIZE.small, font: bold, color: GREY }) });
  }
  /** The Dreda logo, centred. */
  function logo() {
    const logoH = SIZE.logo;
    const logoW = (assets.logo.width / assets.logo.height) * logoH;
    blocks.push({
      height: logoH + SIZE.pad * 3,
      draw: (page, x, top) => page.drawImage(assets.logo, { x: x + (width - logoW) / 2, y: top - logoH, width: logoW, height: logoH }),
    });
  }
  return { blocks, lineH, right, space, centred, dashed, row, label, logo };
}

function layout(receipt: BasketReceipt, assets: Assets, width: number): Block[] {
  const { regular, bold } = assets;
  const SIZE = SIZES[receipt.paper];
  const { blocks, lineH, right, space, centred, dashed, row, label, logo } = kit(assets, width, SIZE);

  // The items table: name, then the two amounts right-aligned in their own columns.
  const amountW = regular.widthOfTextAtSize('0'.repeat(11), SIZE.body);
  const gap = SIZE.pad * 2;
  const actualRight = width;
  const plannedRight = width - amountW - gap;
  const nameW = plannedRight - amountW - gap;
  function tableRow(cells: [string, string, string], font: PDFFont, size: number, color = BLACK, rule: 'thin' | 'solid' | null = 'thin', over = false) {
    const names = wrap(cells[0], font, size, nameW);
    const height = Math.max(names.length * lineH(size), over ? lineH(size) + lineH(SIZE.small) : 0) + SIZE.pad * 2;
    blocks.push({
      height,
      draw: (page, x, top) => {
        const first = top - SIZE.pad - size;
        names.forEach((n, i) => page.drawText(n, { x, y: first - i * lineH(size), size, font, color }));
        right(page, cells[1], x + plannedRight, first, font, size, color);
        if (over) {
          // "12,000 over" in dark red: the word sits under the amount so the column keeps its width.
          right(page, cells[2], x + actualRight, first, bold, size, OVER);
          right(page, 'over', x + actualRight, first - lineH(SIZE.small), bold, SIZE.small, OVER);
        } else right(page, cells[2], x + actualRight, first, font, size, color);
        if (rule) page.drawLine({ start: { x, y: top - height }, end: { x: x + width, y: top - height }, thickness: rule === 'solid' ? 0.8 : 0.4, color: rule === 'solid' ? BLACK : RULE });
      },
    });
  }

  // 1. Header
  logo();
  centred(receipt.header.title, bold, SIZE.title, GREY);
  space(SIZE.pad);
  centred(receipt.header.name, bold, SIZE.name);
  centred(receipt.header.typeLine, regular, SIZE.small, GREY);
  if (receipt.header.description) centred(receipt.header.description, regular, SIZE.small, GREY);
  centred(`Amounts in ${receipt.currency}`, regular, SIZE.small, GREY);
  space(SIZE.pad);

  // 2. Details
  dashed();
  receipt.details.forEach((d) => row(d));
  dashed();

  // 3. Summary
  label('Summary');
  receipt.summary.forEach((d) => row(d));
  for (const o of receipt.overLines) centred(o, bold, SIZE.body);
  dashed();

  // 4. Items
  label('Items');
  const { columns } = receipt;
  tableRow([columns.item, columns.planned, columns.actual], bold, SIZE.body, BLACK, 'solid');
  if (receipt.emptyText) {
    space(SIZE.pad);
    centred(receipt.emptyText, regular, SIZE.body, GREY);
  }
  for (const group of receipt.groups) {
    if (group.label) {
      space(SIZE.pad);
      blocks.push({ height: lineH(SIZE.body), draw: (page, x, top) => page.drawText(group.label!, { x, y: top - SIZE.body, size: SIZE.body, font: bold, color: BLACK }) });
    }
    group.items.forEach((it) => tableRow([it.name, it.plannedText, it.actualText], regular, SIZE.body, BLACK, 'thin', it.over));
    if (group.subtotal) tableRow(['Subtotal', group.subtotal.planned, group.subtotal.actual], bold, SIZE.body, BLACK, null);
  }

  // 4b. Baskets printed with it ("Adjustments for <month>")
  for (const extra of receipt.extras) {
    dashed();
    label(`${extra.title}: ${extra.name}`);
    tableRow([columns.item, columns.planned, columns.actual], bold, SIZE.body, BLACK, 'solid');
    extra.groups.flatMap((g) => g.items).forEach((it) => tableRow([it.name, it.plannedText, it.actualText], regular, SIZE.body, BLACK, 'thin', it.over));
    tableRow(['Total', extra.total.planned, extra.total.actual], bold, SIZE.body, BLACK, null);
  }

  // 5. Adjustments
  if (receipt.adjustments.length) {
    dashed();
    label('Adjustments');
    receipt.adjustments.forEach((a) => row({ label: [a.date, a.title].filter(Boolean).join('  '), value: a.amount }));
  }

  // 6. Notes
  if (receipt.notes) {
    dashed();
    label('Notes');
    for (const l of wrap(receipt.notes, regular, SIZE.body, width)) {
      blocks.push({ height: lineH(SIZE.body), draw: (page, x, top) => page.drawText(l, { x, y: top - SIZE.body, size: SIZE.body, font: regular, color: BLACK }) });
    }
  }

  // 7. Totals
  dashed();
  receipt.totals.forEach((t) => row(t, bold, SIZE.total));
  dashed();

  // 8. Footer
  space(SIZE.pad);
  centred(receipt.footer.text, regular, SIZE.small, GREY);
  centred(receipt.footer.reference, regular, SIZE.small, GREY);
  if (receipt.footer.qr) {
    const qr = qrPath(receipt.footer.qr);
    const side = (receipt.paper === 'a4' ? 26 : 22) * MM;
    blocks.push({
      height: side + 8,
      draw: (page, x, top) => page.drawSvgPath(qr.d, { x: x + (width - side) / 2, y: top - 6, scale: side / qr.size, color: BLACK }),
    });
  }
  return blocks;
}

/** The snapshot as PDF bytes. */
export async function receiptPdf(receipt: BasketReceipt, bytes?: ReceiptAssetBytes): Promise<Uint8Array> {
  const [regularBytes, boldBytes, logoBytes] = bytes ?? (await loadReceiptAssets());
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const assets: Assets = {
    regular: await doc.embedFont(regularBytes, { subset: true }),
    bold: await doc.embedFont(boldBytes, { subset: true }),
    logo: await doc.embedPng(logoBytes),
  };
  doc.setTitle(`${receipt.header.name}, budget snapshot`);
  doc.setSubject(receipt.footer.reference);
  doc.setCreator('Dreda');
  doc.setProducer('Dreda');

  if (receipt.paper === 'receipt') {
    const width = RECEIPT_WIDTH - 2 * RECEIPT_MARGIN;
    const blocks = layout(receipt, assets, width);
    const height = blocks.reduce((s, b) => s + b.height, 0) + 2 * RECEIPT_MARGIN;
    const page = doc.addPage([RECEIPT_WIDTH, height]);
    let top = height - RECEIPT_MARGIN;
    for (const b of blocks) {
      b.draw(page, RECEIPT_MARGIN, top);
      top -= b.height;
    }
    return doc.save();
  }

  flowA4(doc, layout(receipt, assets, A4.column), receipt.header.name, assets);
  return doc.save();
}

/**
 * A4: the blocks down a centred 150 mm column, page after page; a page
 * after the first starts "<name>, continued"; page numbers when there are
 * several. `pages` is known before drawing (for "page 1 of 2" lines).
 */
function flowA4(doc: PDFDocument, blocks: Block[], name: string, assets: Assets, counter?: { pages: number }) {
  const small = SIZES.a4.small;
  const width = A4.column;
  const x = (A4.width - width) / 2;
  const continued = small * LEAD + 8;
  // Count the pages first.
  let count = 1;
  let room = A4.height - A4.top;
  for (const b of blocks) {
    if (room - b.height < A4.bottom) {
      count++;
      room = A4.height - A4.top - continued;
    }
    room -= b.height;
  }
  if (counter) counter.pages = count;
  const pages: PDFPage[] = [];
  let page = doc.addPage([A4.width, A4.height]);
  pages.push(page);
  let top = A4.height - A4.top;
  for (const b of blocks) {
    if (top - b.height < A4.bottom) {
      page = doc.addPage([A4.width, A4.height]);
      pages.push(page);
      top = A4.height - A4.top;
      page.drawText(`${name}, continued`, { x, y: top - small, size: small, font: assets.regular, color: GREY });
      top -= continued;
    }
    b.draw(page, x, top);
    top -= b.height;
  }
  if (pages.length > 1) {
    pages.forEach((p, i) => {
      // A statement's footer says "page N of N" on its last page.
      if (counter && i === pages.length - 1) return;
      const text = `Page ${i + 1} of ${pages.length}`;
      const w = assets.regular.widthOfTextAtSize(text, small);
      p.drawText(text, { x: (A4.width - w) / 2, y: A4.bottom / 2, size: small, font: assets.regular, color: GREY });
    });
  }
  return pages.length;
}

// ---- Debt statements (brief "Debts rebuild", Phase 7: P1 and P2) ----

/** A column of a statement table: left or right aligned, grey for secondary figures. */
export interface StatementColumn {
  title: string;
  align: 'left' | 'right';
  grey?: boolean;
}

/**
 * A debt statement (P1) or a planned debt's plan (P2), drawn with the
 * receipt's look: logo, title, name, grey lines, dashed rules, label and
 * value rows, the total, tables with amounts on the right, then the QR
 * beside the footer lines. Built by src/viewmodels/debtStatement.ts.
 */
export interface StatementDoc {
  /** "Debt statement", printed in capitals. */
  title: string;
  name: string;
  /** Grey lines under the name: "Money you owe · Afriland First Bank", "Amounts in XAF". */
  lines: string[];
  details: ReceiptLine[];
  summary: ReceiptLine[];
  /** "Left to pay  640,000", bold and larger. */
  total: ReceiptLine;
  tables: { label: string; columns: StatementColumn[]; rows: string[][]; empty?: string }[];
  /** The footer lines; "{page}" and "{pages}" are filled in. */
  footer: string[];
  qr: string | null;
  fileName: string;
  /** The PDF's title in its properties. */
  docTitle: string;
}

function statementLayout(st: StatementDoc, assets: Assets, width: number, counter: { pages: number }): Block[] {
  const { regular, bold } = assets;
  const SIZE = SIZES.a4;
  const { blocks, lineH, right, space, centred, dashed, row, label, logo } = kit(assets, width, SIZE);
  const gap = SIZE.pad * 3;

  logo();
  centred(st.title.toUpperCase(), bold, SIZE.title);
  space(SIZE.pad);
  centred(st.name, bold, SIZE.name);
  st.lines.forEach((l) => centred(l, regular, SIZE.small, GREY));
  space(SIZE.pad);
  dashed();
  st.details.forEach((d) => row(d));
  dashed();
  label('Summary');
  st.summary.forEach((d) => row(d));
  space(SIZE.pad * 2);
  row({ label: st.total.label.toUpperCase(), value: st.total.value }, bold, SIZE.total);

  for (const t of st.tables) {
    dashed();
    label(t.label);
    space(SIZE.pad);
    // Each column as wide as its widest cell; the first takes what is left.
    // Right-aligned columns stack from the right edge, left-aligned ones
    // after the first column.
    const widths = t.columns.map((_, c) => Math.max(...[t.columns[c].title, ...t.rows.map((r) => r[c] ?? '')].map((x) => regular.widthOfTextAtSize(x, SIZE.body))));
    const starts: number[] = [];
    let leftEdge = widths[0] + gap * 2;
    let rightEdge = width;
    for (let c = t.columns.length - 1; c >= 1; c--) {
      if (t.columns[c].align !== 'right') continue;
      starts[c] = rightEdge - widths[c];
      rightEdge = starts[c] - gap * 2;
    }
    for (let c = 1; c < t.columns.length; c++) {
      if (t.columns[c].align === 'right') continue;
      starts[c] = leftEdge;
      leftEdge += widths[c] + gap * 2;
    }
    starts[0] = 0;
    const line = (cells: string[]) =>
      blocks.push({
        height: lineH(SIZE.body),
        draw: (page, x, top) =>
          t.columns.forEach((col, c) => {
            const text = cells[c] ?? '';
            const color = col.grey ? GREY : BLACK;
            if (col.align === 'right') right(page, text, x + starts[c] + widths[c], top - SIZE.body, regular, SIZE.body, color);
            else page.drawText(text, { x: x + starts[c], y: top - SIZE.body, size: SIZE.body, font: regular, color });
          }),
      });
    line(t.columns.map((c) => c.title));
    if (!t.rows.length && t.empty) centred(t.empty, regular, SIZE.body, GREY);
    t.rows.forEach(line);
  }

  dashed();
  space(SIZE.pad);
  // The QR on the left, the footer lines beside it.
  const side = 26 * MM;
  const textX = st.qr ? side + gap * 2 : 0;
  const footerLines = (pages: number) => st.footer.flatMap((l) => wrap(l.replace('{page}', String(pages)).replace('{pages}', String(pages)), regular, SIZE.small, width - textX));
  const textH = footerLines(1).length * lineH(SIZE.small);
  blocks.push({
    height: Math.max(st.qr ? side : 0, textH) + SIZE.pad,
    draw: (page, x, top) => {
      if (st.qr) {
        const qr = qrPath(st.qr);
        page.drawSvgPath(qr.d, { x, y: top, scale: side / qr.size, color: BLACK });
      }
      const lines = footerLines(counter.pages);
      const first = top - Math.max(0, ((st.qr ? side : 0) - lines.length * lineH(SIZE.small)) / 2) - SIZE.small;
      lines.forEach((l, i) => page.drawText(l, { x: x + textX, y: first - i * lineH(SIZE.small), size: SIZE.small, font: regular, color: GREY }));
    },
  });
  return blocks;
}

/** A debt statement or plan as PDF bytes (A4). */
export async function statementPdf(st: StatementDoc, bytes?: ReceiptAssetBytes): Promise<Uint8Array> {
  const [regularBytes, boldBytes, logoBytes] = bytes ?? (await loadReceiptAssets());
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const assets: Assets = {
    regular: await doc.embedFont(regularBytes, { subset: true }),
    bold: await doc.embedFont(boldBytes, { subset: true }),
    logo: await doc.embedPng(logoBytes),
  };
  doc.setTitle(st.docTitle);
  doc.setCreator('Dreda');
  doc.setProducer('Dreda');
  const counter = { pages: 1 };
  flowA4(doc, statementLayout(st, assets, A4.column, counter), st.name, assets, counter);
  return doc.save();
}

// ---- Getting it to the person ----

export function receiptFile(bytes: Uint8Array, fileName: string): File {
  return new File([bytes as BlobPart], fileName, { type: 'application/pdf' });
}

/** True where the share sheet takes files (phones, tablets, some desktops). */
export function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
}

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The share sheet with the PDF where it's supported, else a download. */
export async function shareOrDownload(file: File, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (canShareFiles()) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // No user gesture left (the PDF took too long) or refused: download instead.
    }
  }
  downloadFile(file);
  return 'downloaded';
}
