// Quick notes: typed text laid out as a simple, tidy PDF with pdf-lib. The
// standard PDF fonts cover Latin-1 and a little more; any other character is
// replaced so the note always renders.
import type { PDFFont } from 'pdf-lib';

export type NotePaper = 'a4' | 'letter';

export interface Note {
  title: string;
  body: string;
  paper: NotePaper;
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
      let cut = line.length - 1;
      while (cut > 1 && measure(line.slice(0, cut)) > width) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line.trim() || !lines.length) lines.push(line.trimEnd());
  return lines;
}

/** Render a note to PDF bytes. */
export async function noteToPdf(note: Note, now = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [w, h] = SIZES[note.paper];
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
