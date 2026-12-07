// A page-shaped canvas preview for each staged document's hologram: the first
// PDF page (through the app's shared pdf.js cache), the image, the first lines
// of text, or a card with the format's name. It never fails: a document it
// cannot read gets the card.
import type { StagedDoc } from '@print-portal/client/documents';
import { openPdf, renderPage } from '@/lib/print/pdf';

const THUMB = 384;

export async function makeThumb(doc: StagedDoc): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  try {
    if (doc.format.preview === 'pdf') await pdfThumb(doc, canvas);
    else if (doc.format.preview === 'image') await imageThumb(doc, canvas);
    else if (doc.format.mime === 'text/plain') textThumb(doc.bytes, canvas);
    else cardThumb(doc.format.label, canvas);
  } catch (e) {
    console.warn(`No preview for ${doc.name}`, e);
    cardThumb(doc.format.label, canvas);
  }
  return canvas;
}

async function pdfThumb(doc: StagedDoc, canvas: HTMLCanvasElement) {
  const pdf = await openPdf(doc.id, doc.bytes);
  await renderPage(pdf, 1, canvas, THUMB / (globalThis.devicePixelRatio || 1), new AbortController().signal);
}

async function imageThumb(doc: StagedDoc, canvas: HTMLCanvasElement) {
  const bitmap = await createImageBitmap(new Blob([doc.bytes], { type: doc.format.mime }));
  const scale = Math.min(1, THUMB / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
}

function textThumb(bytes: Uint8Array, canvas: HTMLCanvasElement) {
  canvas.width = THUMB;
  canvas.height = Math.round(THUMB * 1.414);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#222';
  ctx.font = '13px monospace';
  const text = new TextDecoder().decode(bytes.subarray(0, 4000));
  text
    .split('\n')
    .slice(0, 34)
    .forEach((line, i) => ctx.fillText(line.slice(0, 48), 16, 24 + i * 15));
}

function cardThumb(label: string, canvas: HTMLCanvasElement) {
  canvas.width = THUMB;
  canvas.height = Math.round(THUMB * 1.414);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#e8e4f0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#3a2a5a';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label.toUpperCase(), canvas.width / 2, canvas.height / 2);
}
