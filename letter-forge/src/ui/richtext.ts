// The writing view's contenteditable markup, to and from `RichText`.
//
// Canonical markup: one top-level element per block (`p`, `h1`, `h2`,
// `blockquote`) with `text-align` inline, runs as text wrapped in `b`, `i` and
// `u` (outermost in that order), and `<br>` alone in an empty block so it
// keeps its height. The parser accepts whatever the browser produces while
// editing (divs, spans with inline styles, strong/em, nested blocks, `<br>`)
// and flattens it back to blocks and runs.
import type { Align, Block, BlockType, RichText, Run } from '../model.ts';

const TAG: Record<BlockType, string> = { p: 'p', h1: 'h1', h2: 'h2', quote: 'blockquote' };
const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'LI', 'UL', 'OL', 'PRE']);
const ALIGNS: Align[] = ['left', 'center', 'right', 'justify'];

function escape(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function runHtml(run: Run): string {
  let html = escape(run.text);
  if (run.underline) html = `<u>${html}</u>`;
  if (run.italic) html = `<i>${html}</i>`;
  if (run.bold) html = `<b>${html}</b>`;
  return html;
}

/** Canonical markup for a body. */
export function toHtml(body: RichText): string {
  return body
    .map((block) => {
      // Only known tags and alignments reach the markup: a crafted draft cannot inject attributes or elements.
      const tag = Object.hasOwn(TAG, block.type) ? TAG[block.type] : 'p';
      const align = ALIGNS.includes(block.align) ? block.align : 'left';
      const inner = (Array.isArray(block.runs) ? block.runs : []).map(runHtml).join('');
      return `<${tag} style="text-align: ${align};">${inner || '<br>'}</${tag}>`;
    })
    .join('');
}

interface Marks {
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

function blockType(el: Element): BlockType | null {
  switch (el.tagName) {
    case 'H1':
      return 'h1';
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6':
      return 'h2';
    case 'BLOCKQUOTE':
      return 'quote';
    case 'P':
    case 'DIV':
    case 'LI':
    case 'PRE':
      return 'p';
    default:
      return null;
  }
}

function alignOf(el: HTMLElement): Align | null {
  const a = (el.style?.textAlign || el.getAttribute('align') || '').toLowerCase();
  if (a === 'start') return 'left';
  if (a === 'end') return 'right';
  return (ALIGNS as string[]).includes(a) ? (a as Align) : null;
}

function marksOf(el: HTMLElement, marks: Marks): Marks {
  const tag = el.tagName;
  const style = el.style;
  const weight = style?.fontWeight;
  const bold =
    tag === 'B' || tag === 'STRONG' || weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
      ? true
      : weight === 'normal' || (weight !== '' && weight !== undefined && Number(weight) < 600)
        ? false
        : marks.bold;
  const italic =
    tag === 'I' || tag === 'EM' || style?.fontStyle === 'italic'
      ? true
      : style?.fontStyle === 'normal'
        ? false
        : marks.italic;
  const underline = tag === 'U' || (style?.textDecoration ?? '').includes('underline') ? true : marks.underline;
  return { bold, italic, underline };
}

function sameMarks(a: Run, b: Run): boolean {
  return !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline;
}

/** Read the editor's DOM back into blocks. Always returns at least one block. */
export function fromDom(root: HTMLElement): RichText {
  const blocks: Block[] = [];
  let current: Block | null = null;
  const start = (type: BlockType, align: Align): Block => {
    current = { type, align, runs: [] };
    blocks.push(current);
    return current;
  };
  const push = (text: string, marks: Marks, type: BlockType, align: Align) => {
    // Runs never hold line breaks: a stray newline in a text node starts a paragraph.
    const parts = text.replace(/\r/g, '').split('\n');
    parts.forEach((part, i) => {
      if (i > 0 || !current) start(type, align);
      if (!part) return;
      const run: Run = { text: part.replace(/\t/g, ' ').replace(/ /g, ' ') };
      if (marks.bold) run.bold = true;
      if (marks.italic) run.italic = true;
      if (marks.underline) run.underline = true;
      const runs = current!.runs;
      const last = runs.at(-1);
      if (last && sameMarks(last, run)) last.text += run.text;
      else runs.push(run);
    });
  };

  const walk = (node: Node, marks: Marks, type: BlockType, align: Align) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        push(child.textContent ?? '', marks, type, align);
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      if (child.tagName === 'BR') {
        // A trailing <br> only props an empty block open; any other starts a new paragraph.
        const isLast =
          !child.nextSibling || (child.nextSibling.nodeType === Node.TEXT_NODE && !child.nextSibling.textContent);
        if (!current) start(type, align);
        else if (!isLast) start(type, align);
        continue;
      }
      if (BLOCK_TAGS.has(child.tagName)) {
        const t = blockType(child) ?? type;
        const a = alignOf(child) ?? align;
        start(t, a);
        walk(child, marksOf(child, marks), t, a);
        // Text after a nested block belongs to a new paragraph of the outer type.
        current = null;
        continue;
      }
      walk(child, marksOf(child, marks), type, align);
    }
  };

  walk(root, { bold: false, italic: false, underline: false }, 'p', 'left');
  // A block that only ever got a <br>, or none at all, keeps one empty run.
  for (const block of blocks) if (!block.runs.length) block.runs.push({ text: '' });
  return blocks.length ? blocks : [{ type: 'p', align: 'left', runs: [{ text: '' }] }];
}

const CANONICAL = new Set(['P', 'H1', 'H2', 'BLOCKQUOTE']);

/**
 * Whether the editor's blocks no longer map one to one onto `body` (the
 * browser made a div, nested a block, split a line with <br> or left bare
 * text), so the DOM must be rebuilt. Inline markup the parser reads (strong,
 * spans with styles) is left alone: rebuilding moves the caret out of the
 * browser's pending typing style (Ctrl+B off, say).
 */
export function needsRebuild(root: HTMLElement, body: RichText): boolean {
  if (root.children.length !== body.length) return true;
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent) return true;
    if (!(node instanceof HTMLElement)) continue;
    if (!CANONICAL.has(node.tagName)) return true;
    if (node.querySelector('p,div,h1,h2,h3,h4,h5,h6,blockquote,li,ul,ol,pre')) return true;
  }
  return false;
}

/** Two bodies with the same blocks, runs and styles. */
export function sameBody(a: RichText, b: RichText): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function normalize(body: RichText): RichText {
  return body.map((b) => ({
    type: b.type,
    align: b.align,
    runs: b.runs
      .filter((r) => r.text)
      .map((r) => ({ text: r.text, bold: !!r.bold, italic: !!r.italic, underline: !!r.underline })),
  }));
}

// ---------------------------------------------------------------------------
// Caret positions as (block, character offset), so the DOM can be rebuilt
// from the model (after undo, a block change or normalisation) without
// losing the user's place.

export interface Caret {
  block: number;
  offset: number;
  /** The other end of a selection, when it is not collapsed. */
  focus?: { block: number; offset: number };
}

function topBlock(root: HTMLElement, node: Node): Element | null {
  let n: Node | null = node;
  while (n && n.parentNode !== root) n = n.parentNode;
  return n instanceof Element ? n : null;
}

function pointOf(root: HTMLElement, node: Node, offset: number): { block: number; offset: number } | null {
  if (node === root) {
    const block = Math.min(offset, root.children.length - 1);
    return block >= 0 ? { block, offset: 0 } : null;
  }
  const block = topBlock(root, node);
  if (!block) return null;
  const index = Array.prototype.indexOf.call(root.children, block);
  const range = document.createRange();
  range.selectNodeContents(block);
  range.setEnd(node, offset);
  return { block: index, offset: range.toString().length };
}

/** The selection inside `root`, or null when it is elsewhere. */
export function saveCaret(root: HTMLElement): Caret | null {
  const sel = root.ownerDocument.getSelection();
  if (!sel || !sel.rangeCount || !sel.anchorNode || !root.contains(sel.anchorNode)) return null;
  const anchor = pointOf(root, sel.anchorNode, sel.anchorOffset);
  if (!anchor) return null;
  const focus = sel.focusNode && root.contains(sel.focusNode) ? pointOf(root, sel.focusNode, sel.focusOffset) : null;
  return focus && (focus.block !== anchor.block || focus.offset !== anchor.offset) ? { ...anchor, focus } : anchor;
}

function locate(root: HTMLElement, at: { block: number; offset: number }): [Node, number] | null {
  const block = root.children[Math.min(at.block, root.children.length - 1)];
  if (!block) return null;
  const walker = root.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let left = at.offset;
  let last: Text | null = null;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length;
    if (left <= len) return [n, left];
    left -= len;
    last = n;
  }
  return last ? [last, last.data.length] : [block, 0];
}

export function restoreCaret(root: HTMLElement, caret: Caret | null): void {
  if (!caret) return;
  const sel = root.ownerDocument.getSelection();
  const a = locate(root, caret);
  if (!sel || !a) return;
  const f = caret.focus ? locate(root, caret.focus) : a;
  if (!f) return;
  sel.setBaseAndExtent(a[0], a[1], f[0], f[1]);
}

/** The blocks the selection touches, in order (the caret's block when collapsed). */
export function selectedBlocks(caret: Caret | null, count: number): number[] {
  if (!caret) return [];
  const a = caret.block;
  const b = caret.focus?.block ?? a;
  const out: number[] = [];
  for (let i = Math.min(a, b); i <= Math.max(a, b) && i < count; i++) out.push(i);
  return out;
}

/** Words in the body from a code point offset in one block onwards: the part that did not fit. */
export function wordsFrom(body: RichText, block: number, offset: number): number {
  const rest = [
    Array.from(body[block]?.runs.map((r) => r.text).join('') ?? '')
      .slice(offset)
      .join(''),
    ...body.slice(block + 1).map((b) => b.runs.map((r) => r.text).join('')),
  ].join(' ');
  return rest.split(/\s+/).filter(Boolean).length;
}
