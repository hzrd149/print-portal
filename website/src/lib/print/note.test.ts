import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { sniffFormat } from '../../../../napplet/src/formats';
import { noteFileName, noteToPdf, wrapText } from './note';

describe('quick notes', () => {
  it('renders a valid PDF on the chosen paper', async () => {
    const bytes = await noteToPdf({ title: 'Shopping', body: 'Milk\nEggs\nCafé ☕ 日本', paper: 'letter' });
    expect(sniffFormat(bytes)).toBe('application/pdf');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe('Shopping');
    const { width, height } = pdf.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([612, 792]);
  });

  it('flows long text onto more pages', async () => {
    const body = Array.from({ length: 120 }, (_, i) => `Line ${i + 1} of a long note.`).join('\n');
    const pdf = await PDFDocument.load(await noteToPdf({ title: '', body, paper: 'a4' }));
    expect(pdf.getPageCount()).toBe(3);
    expect(Math.round(pdf.getPage(0).getSize().width)).toBe(595);
  });

  it('wraps words and splits ones that are too long', () => {
    const measure = (s: string) => s.length;
    expect(wrapText('the quick brown fox', 10, measure)).toEqual(['the quick', 'brown fox']);
    expect(wrapText('abcdefghijkl', 5, measure)).toEqual(['abcde', 'fghij', 'kl']);
    expect(wrapText('', 5, measure)).toEqual(['']);
  });

  it('names the file after the title', () => {
    expect(noteFileName('  Hello / world ')).toBe('Hello world.pdf');
    expect(noteFileName('')).toMatch(/^Note .+\.pdf$/);
  });
});
