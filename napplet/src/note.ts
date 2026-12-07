// Quick notes: typed text laid out as a simple, tidy PDF with pdf-lib. The
// standard PDF fonts cover Latin-1 and a little more; any other character is
// replaced so the note always renders.
import { isDimension, type MediaDimensions } from '@print-portal/client/print-options';
import type { PDFFont } from 'pdf-lib';

export type NotePaper = 'a4' | 'letter';

export interface Note {
  title: string;
  body: string;
  paper: NotePaper | MediaDimensions;
}

const SIZES: Record<NotePaper, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const MARGIN = 64;
const BODY_SIZE = 11.5;
const LEADING = 17;
const TITLE_SIZE = 22;

/** Replace characters the font cannot draw, and tabs with spaces. */
function encodable(font: PDFFont, text: string) {
  const known = new Set(font.getCharacterSet());
  return Array.from(text.replace(/\t/g, '    '), (c) => (c === '\n' || known.has(c.codePointAt(0)!) ? c : '?')).join(
    '',
  );
}

/** Break one paragraph into lines that fit `width`, splitting words that are too long on their own. */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  if (!text) return [''];
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/(\s+)/)) {
    if (!word) continue;
    const candidate = line + word;
    if (measure(candidate) <= width) {
      line = candidate;
      continue;
    }
    if (line.trim()) lines.push(line.trimEnd());
    line = /^\s+$/.test(word) ? '' : word;
    while (measure(line) > width) {
      const chars = Array.from(line);
      let low = 0,
        high = chars.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (measure(chars.slice(0, mid).join('')) <= width) low = mid;
        else high = mid - 1;
      }
      if (!low) throw Error('A character is wider than the paper. Reduce the font size or margins.');
      lines.push(chars.slice(0, low).join(''));
      line = chars.slice(low).join('');
    }
  }
  if (line.trim() || !lines.length) lines.push(line.trimEnd());
  return lines;
}

function pageSize(paper: Note['paper']): [number, number] {
  if (typeof paper === 'string') return SIZES[paper];
  if (!isDimension(paper.x) || !isDimension(paper.y)) throw Error('Enter positive paper dimensions.');
  const points = (n: number) => (n * 72) / 2540;
  if (points(paper.x) > 14400 || points(paper.y) > 14400) throw Error('PDF sheets must be 200 inches or smaller.');
  return [points(paper.x), points(paper.y)];
}

export const CARD_DEFAULTS = {
  font: 'Helvetica',
  size: 18,
  margin: 12,
  horizontal: 'center',
  vertical: 'middle',
} as const;
export interface CardStyle {
  font: 'Helvetica' | 'Times-Roman' | 'Courier';
  fontFile?: Uint8Array;
  size: number;
  margin: number;
  horizontal: 'left' | 'center' | 'right';
  vertical: 'top' | 'middle' | 'bottom';
}

/** Cards always fit a single sheet. Refuse clipping and silent glyph replacement. */
export async function cardToPdf(note: Note, style: CardStyle): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const { size, margin } = style;
  const [w, h] = pageSize(note.paper);
  const width = w - 2 * margin;
  if (!(Number.isFinite(size) && size > 0 && Number.isFinite(margin) && margin >= 0 && width > 0 && h > 2 * margin))
    throw Error('Enter a positive font size and margins that fit the paper.');
  if (style.fontFile) pdf.registerFontkit((await import('@pdf-lib/fontkit')).default);
  const font = await pdf.embedFont(style.fontFile ?? style.font);
  const text = [note.title.trim(), note.body].filter(Boolean).join('\n').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  const known = new Set(font.getCharacterSet());
  const missing = Array.from(new Set(Array.from(text).filter((c) => c !== '\n' && !known.has(c.codePointAt(0)!))));
  if (missing.length) throw Error(`Font is missing: ${missing.slice(0, 12).join(' ')}. Choose another font.`);
  const measure = (s: string) => font.widthOfTextAtSize(s, size);
  const lines = text.split('\n').flatMap((line) => wrapText(line, width, measure));
  const ascent = font.heightAtSize(size, { descender: false });
  const lineHeight = font.heightAtSize(size);
  const leading = Math.max(size * 1.2, lineHeight);
  const block = lineHeight + (lines.length - 1) * leading;
  const spare = h - 2 * margin - block;
  if (spare < 0) throw Error('Text overflows this card. Reduce the font size or margins, or choose larger paper.');
  const offset = style.vertical === 'middle' ? spare / 2 : style.vertical === 'bottom' ? spare : 0;
  const page = pdf.addPage([w, h]);
  lines.forEach((line, i) => {
    const gap = width - measure(line);
    const x = margin + (style.horizontal === 'center' ? gap / 2 : style.horizontal === 'right' ? gap : 0);
    page.drawText(line, { font, size, x, y: h - margin - offset - ascent - i * leading });
  });
  pdf.setTitle(note.title || 'Card');
  return new Uint8Array(await pdf.save());
}

/** Render a note to PDF bytes. */
export async function noteToPdf(note: Note, now = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [w, h] = pageSize(note.paper);
  if (w <= 2 * MARGIN || h < 2 * MARGIN + 100)
    throw Error('Paper is too small for the note layout. Choose Card / slip.');
  const width = w - MARGIN * 2;
  const ink = rgb(0.16, 0.13, 0.11);
  const soft = rgb(0.45, 0.41, 0.37);
  const title = encodable(bold, note.title.trim());

  pdf.setTitle(title || 'Note');
  pdf.setCreator('Print Portal');
  pdf.setProducer('Print Portal');
  pdf.setCreationDate(now);

  let page = pdf.addPage([w, h]);
  let y = h - MARGIN;

  if (title) {
    for (const line of wrapText(title, width, (s) => bold.widthOfTextAtSize(s, TITLE_SIZE))) {
      y -= TITLE_SIZE;
      page.drawText(line, { x: MARGIN, y, size: TITLE_SIZE, font: bold, color: ink });
      y -= 6;
    }
    y -= 4;
    page.drawText(now.toLocaleDateString(undefined, { dateStyle: 'long' }), {
      x: MARGIN,
      y: y - 10,
      size: 9.5,
      font: regular,
      color: soft,
    });
    y -= 22;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: w - MARGIN, y },
      thickness: 0.75,
      color: rgb(0.85, 0.82, 0.76),
    });
    y -= 18;
  }

  const body = encodable(regular, note.body.replace(/\r\n?/g, '\n'));
  for (const paragraph of body.split('\n')) {
    for (const line of wrapText(paragraph, width, (s) => regular.widthOfTextAtSize(s, BODY_SIZE))) {
      if (y - LEADING < MARGIN) {
        page = pdf.addPage([w, h]);
        y = h - MARGIN;
      }
      y -= LEADING;
      if (line) page.drawText(line, { x: MARGIN, y, size: BODY_SIZE, font: regular, color: ink });
    }
  }

  const pages = pdf.getPages();
  if (pages.length > 1)
    pages.forEach((p, i) => {
      const label = `${i + 1} / ${pages.length}`;
      p.drawText(label, {
        x: w - MARGIN - regular.widthOfTextAtSize(label, 9),
        y: MARGIN / 2,
        size: 9,
        font: regular,
        color: soft,
      });
    });

  return new Uint8Array(await pdf.save());
}

/** A filename for the note: its title, or "Note" with the time. */
export function noteFileName(title: string, now = new Date()) {
  const clean = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .trim();
  return `${clean || `Note ${now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`}.pdf`;
}
