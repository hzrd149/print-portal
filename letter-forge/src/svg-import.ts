// Import a user's SVG file as plain vector parts. Pure, no DOM.
//
// Uploaded SVG never reaches the DOM or the PDF. This module reads it with a
// small XML tokenizer, resolves styles, transforms, `use` references and
// basic shapes, and keeps only path geometry (absolute M/L/C/Z, transforms
// baked in) and flat paints. Everything else (scripts, event handlers,
// images, text, external references, filters, clips) is dropped by
// construction, so it is also the sanitizer: `vectorToSvg` writes the
// canonical stored form, which `importSvg` reads back identically.
import {
  IDENTITY,
  type Matrix,
  mul,
  num,
  parsePath,
  rotate,
  scale,
  type Seg,
  segsToPath,
  transformSegs,
  translate,
} from './art.ts';

/** A paint: a CSS hex colour, or 'current' for SVG `currentColor` (the app tints it with the element's colour). */
export interface VectorPaint {
  /** `#rrggbb` (lowercase) or `'current'`. */
  color: string | 'current';
  /** 0..1: opacity, fill-/stroke-opacity, colour alpha and group opacity multiplied together. */
  opacity: number;
}

/** A stroke, its width and dashes in the vector's units. */
export interface VectorStroke extends VectorPaint {
  width: number;
  cap: 'butt' | 'round';
  join: 'miter' | 'round';
  dash?: number[];
}

/** One drawn path: absolute M/L/C/Z path data and its paints. */
export interface VectorPart {
  d: string;
  fill?: VectorPaint;
  evenOdd?: boolean;
  stroke?: VectorStroke;
}

/** An imported drawing, in viewBox units with the viewBox origin moved to 0,0. */
export interface Vector {
  width: number;
  height: number;
  parts: VectorPart[];
}

/** The largest SVG source accepted, in bytes. */
export const MAX_SVG_BYTES: number = 512 * 1024;
/** The most parts one drawing may have. */
export const MAX_PARTS: number = 4000;
/** The most path coordinates (numbers) in one drawing, after `use` expansion. */
const MAX_COORDS = 1_000_000;
/** Elements visited while drawing; stops `use` fan-out of invisible content. */
const MAX_VISITS = 200_000;
/** Element nesting depth, so recursion cannot exhaust the stack. */
const MAX_DEPTH = 256;
/** Nested `use` references. */
const MAX_USE_DEPTH = 16;

const SVG_NS = 'http://www.w3.org/2000/svg';

const notSvg = () => Error('Not an SVG file');
const damaged = () => Error('This SVG file is damaged');
const tooComplex = () => Error('This SVG is too complex');
const noShapes = () => Error('This SVG has no shapes to draw');

// ---------------------------------------------------------------------------
// XML

interface XNode {
  /** Local name (without prefix). */
  name: string;
  /** In the SVG namespace (or unprefixed without a namespace declaration). */
  svg: boolean;
  /** Qualified attribute names to decoded values (null prototype: names are untrusted). */
  attrs: Record<string, string>;
  children: XNode[];
  /** Concatenated text and CDATA content; only `<style>` uses it. */
  text: string;
}

const NAME = /[A-Za-z_][\w.:-]*/y;
const SPACE = /[ \t\r\n]*/y;

/** Decode the five predefined entities and character references; anything else is malformed. */
function decode(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([A-Za-z]+));|&/g, (_, hex, dec, name) => {
    if (hex !== undefined || dec !== undefined) {
      const cp = hex !== undefined ? parseInt(hex, 16) : Number(dec);
      if (!(cp > 0 && cp <= 0x10ffff)) throw damaged();
      return String.fromCodePoint(cp);
    }
    const named: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
    if (name === undefined || !Object.hasOwn(named, name)) throw damaged();
    return named[name]!;
  });
}

function parseXml(src: string): XNode {
  let i = 0;
  const n = src.length;
  let root: XNode | null = null;
  const stack: { node: XNode; qname: string; ns: Map<string, string> }[] = [];
  const skip = () => {
    SPACE.lastIndex = i;
    SPACE.exec(src);
    const moved = SPACE.lastIndex > i;
    i = SPACE.lastIndex;
    return moved;
  };
  const text = (t: string) => {
    const top = stack[stack.length - 1];
    if (top) top.node.text += t;
    else if (t.trim()) throw notSvg();
  };

  while (i < n) {
    const lt = src.indexOf('<', i);
    const end = lt < 0 ? n : lt;
    if (end > i) text(decode(src.slice(i, end)));
    if (lt < 0) break;
    i = lt;
    if (src.startsWith('<!--', i)) {
      const e = src.indexOf('-->', i + 4);
      if (e < 0) throw damaged();
      i = e + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i + 9);
      if (e < 0 || !stack.length) throw damaged();
      text(src.slice(i + 9, e));
      i = e + 3;
    } else if (src.startsWith('<?', i)) {
      const e = src.indexOf('?>', i + 2);
      if (e < 0) throw damaged();
      i = e + 2;
    } else if (src.startsWith('<!', i)) {
      if (src.slice(i, i + 9).toUpperCase() !== '<!DOCTYPE' || root || stack.length) throw damaged();
      // Find the closing '>', stepping over quoted literals and the internal subset.
      let j = i + 9;
      let subset = false;
      let quote = '';
      for (; j < n; j++) {
        const c = src[j];
        if (quote) {
          if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '[') subset = true;
        else if (c === ']') subset = false;
        else if (c === '>' && !subset) break;
      }
      if (j >= n) throw damaged();
      // Entity declarations are how XML bombs and external entity reads work.
      if (/<!ENTITY/i.test(src.slice(i, j))) throw Error('This SVG declares entities, which are not allowed');
      i = j + 1;
    } else if (src[i + 1] === '/') {
      i += 2;
      NAME.lastIndex = i;
      const m = NAME.exec(src);
      if (!m) throw damaged();
      i = NAME.lastIndex;
      skip();
      if (src[i] !== '>') throw damaged();
      i++;
      const top = stack.pop();
      if (!top || top.qname !== m[0]) throw damaged();
    } else {
      i++;
      NAME.lastIndex = i;
      const m = NAME.exec(src);
      if (!m) {
        if (!root && !stack.length) throw notSvg();
        throw damaged();
      }
      i = NAME.lastIndex;
      const qname = m[0];
      const attrs: Record<string, string> = Object.create(null);
      let self = false;
      for (;;) {
        const spaced = skip();
        const c = src[i];
        if (c === undefined) throw damaged();
        if (c === '>') {
          i++;
          break;
        }
        if (c === '/' && src[i + 1] === '>') {
          i += 2;
          self = true;
          break;
        }
        if (!spaced) throw damaged();
        NAME.lastIndex = i;
        const a = NAME.exec(src);
        if (!a) throw damaged();
        i = NAME.lastIndex;
        skip();
        if (src[i] !== '=') throw damaged();
        i++;
        skip();
        const q = src[i];
        if (q !== '"' && q !== "'") throw damaged();
        const e = src.indexOf(q, i + 1);
        if (e < 0) throw damaged();
        const raw = src.slice(i + 1, e);
        if (raw.includes('<')) throw damaged();
        attrs[a[0]] = decode(raw);
        i = e + 1;
      }

      // Resolve the element's namespace from the declarations in scope.
      const parent = stack[stack.length - 1];
      let ns = parent?.ns ?? new Map<string, string>();
      for (const key in attrs) {
        if (key === 'xmlns' || key.startsWith('xmlns:')) {
          if (ns === parent?.ns) ns = new Map(ns);
          ns.set(key === 'xmlns' ? '' : key.slice(6), attrs[key]!);
        }
      }
      const colon = qname.indexOf(':');
      const prefix = colon < 0 ? '' : qname.slice(0, colon);
      const uri = ns.get(prefix);
      const node: XNode = {
        name: qname.slice(colon + 1),
        svg: uri === SVG_NS || (uri === undefined && (prefix === '' || prefix === 'svg')),
        attrs,
        children: [],
        text: '',
      };
      if (parent) parent.node.children.push(node);
      else {
        if (root) throw damaged();
        // Check the root at once: a non-SVG document is refused before anything else can fail.
        if (node.name !== 'svg' || !node.svg) throw notSvg();
        root = node;
      }
      if (!self) {
        if (stack.length >= MAX_DEPTH) throw tooComplex();
        stack.push({ node, qname, ns });
      }
    }
  }
  if (stack.length) throw damaged();
  if (!root) throw notSvg();
  return root;
}

// ---------------------------------------------------------------------------
// CSS

/** Properties read from attributes, `<style>` rules and `style` attributes. */
const PROPS = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'opacity',
  'display',
  'visibility',
  'color',
  'stop-color',
  'stop-opacity',
]);

interface Rule {
  el?: string;
  cls?: string;
  id?: string;
  specificity: number;
  order: number;
  decls: [string, string][];
}

function declarations(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const d of text.split(';')) {
    const colon = d.indexOf(':');
    if (colon < 0) continue;
    const prop = d.slice(0, colon).trim().toLowerCase();
    const value = d
      .slice(colon + 1)
      .replace(/!\s*important\s*$/i, '')
      .trim();
    if (PROPS.has(prop) && value) out.push([prop, value]);
  }
  return out;
}

/** Simple rules only: `el`, `.cls`, `#id`, `el.cls`; at-rules and other selectors are skipped. */
function parseCss(css: string, rules: Rule[]): void {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    const semi = css.indexOf(';', i);
    if (css.slice(i).trimStart().startsWith('@')) {
      if (semi >= 0 && (open < 0 || semi < open)) {
        i = semi + 1;
        continue;
      }
      if (open < 0) return;
      // Skip the whole block, nested rules included.
      let depth = 0;
      let j = open;
      for (; j < css.length; j++) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}' && --depth === 0) break;
      }
      i = j + 1;
      continue;
    }
    if (open < 0) return;
    const close = css.indexOf('}', open);
    if (close < 0) return;
    const decls = declarations(css.slice(open + 1, close));
    for (const raw of css.slice(i, open).split(',')) {
      const sel = raw.trim();
      let m: RegExpExecArray | null;
      const rule = { decls, order: rules.length };
      if ((m = /^#([\w-]+)$/.exec(sel))) rules.push({ ...rule, id: m[1], specificity: 100 });
      else if ((m = /^([A-Za-z][\w-]*)?\.([\w-]+)$/.exec(sel)))
        rules.push({ ...rule, el: m[1], cls: m[2], specificity: m[1] ? 11 : 10 });
      else if ((m = /^([A-Za-z][\w-]*)$/.exec(sel))) rules.push({ ...rule, el: m[1], specificity: 1 });
    }
    i = close + 1;
  }
}

function matches(rule: Rule, node: XNode): boolean {
  if (rule.id !== undefined) return node.attrs.id === rule.id;
  if (rule.el !== undefined && rule.el !== node.name) return false;
  if (rule.cls !== undefined) return (node.attrs.class ?? '').split(/\s+/).includes(rule.cls);
  return true;
}

// ---------------------------------------------------------------------------
// Values

const NUM = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const LENGTH = new RegExp(`^(${NUM})\\s*(px|mm|cm|in|pt|pc|em|ex|%)?$`, 'i');
const UNIT: Record<string, number> = {
  px: 1,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
  pt: 96 / 72,
  pc: 16,
  em: 16,
  ex: 8,
};

/** A length in user units; percentages of `ref`, or null without one. */
function length(v: string | undefined, ref: number | null): number | null {
  if (v === undefined) return null;
  const m = LENGTH.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? 'px').toLowerCase();
  if (unit === '%') return ref === null ? null : (n * ref) / 100;
  return n * UNIT[unit]!;
}

/** An opacity (number or percentage) clamped to 0..1, or null. */
function alpha(v: string): number | null {
  const m = new RegExp(`^(${NUM})(%?)$`).exec(v.trim());
  if (!m) return null;
  const a = Number(m[1]) / (m[2] ? 100 : 1);
  return Math.min(1, Math.max(0, a));
}

const round3 = (n: number) => Number(num(n));

function numbers(v: string): number[] | null {
  const parts = v
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  const out = parts.map(Number);
  return out.every(Number.isFinite) ? out : null;
}

/** A `transform` attribute; an invalid list is ignored, as in browsers. */
function parseTransform(v: string | undefined): Matrix {
  if (!v) return IDENTITY;
  const re = /\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)\s*,?/y;
  let m = IDENTITY;
  let pos = 0;
  for (;;) {
    re.lastIndex = pos;
    const r = re.exec(v);
    if (!r) break;
    pos = re.lastIndex;
    const a = numbers(r[2]!);
    if (!a) return IDENTITY;
    let t: Matrix | null = null;
    const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
    switch (r[1]) {
      case 'matrix':
        if (a.length === 6) t = a as Matrix;
        break;
      case 'translate':
        if (a.length === 1 || a.length === 2) t = translate(a[0]!, a[1] ?? 0);
        break;
      case 'scale':
        if (a.length === 1 || a.length === 2) t = scale(a[0]!, a[1] ?? a[0]!);
        break;
      case 'rotate':
        if (a.length === 1 || a.length === 3) t = rotate(a[0]!, a[1] ?? 0, a[2] ?? 0);
        break;
      case 'skewX':
        if (a.length === 1) t = [1, 0, tan(a[0]!), 1, 0, 0];
        break;
      case 'skewY':
        if (a.length === 1) t = [1, tan(a[0]!), 0, 1, 0, 0];
        break;
    }
    if (!t) return IDENTITY;
    m = mul(m, t);
  }
  return v.slice(pos).trim() ? IDENTITY : m;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function parseViewBox(v: string | undefined): Box | null {
  const a = v === undefined ? null : numbers(v);
  if (!a || a.length !== 4 || !(a[2]! > 0) || !(a[3]! > 0)) return null;
  return { x: a[0]!, y: a[1]!, w: a[2]!, h: a[3]! };
}

/** The viewBox-to-viewport matrix (`preserveAspectRatio`, default xMidYMid meet). */
function fit(vb: Box, w: number, h: number, par: string | undefined): Matrix {
  const words = (par ?? '').trim().split(/\s+/);
  if (words[0] === 'defer') words.shift();
  const align = words[0] || 'xMidYMid';
  const sx = w / vb.w;
  const sy = h / vb.h;
  if (align === 'none') return mul(scale(sx, sy), translate(-vb.x, -vb.y));
  const k = words[1] === 'slice' ? Math.max(sx, sy) : Math.min(sx, sy);
  const ax = align.startsWith('xMin') ? 0 : align.startsWith('xMax') ? 1 : 0.5;
  const ay = align.endsWith('YMin') ? 0 : align.endsWith('YMax') ? 1 : 0.5;
  return mul(translate((w - vb.w * k) * ax, (h - vb.h * k) * ay), mul(scale(k), translate(-vb.x, -vb.y)));
}

// ---------------------------------------------------------------------------
// Colours

interface Rgba {
  color: string;
  alpha: number;
}

const NAMED: Record<string, string> = Object.fromEntries(
  (
    'aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 ' +
    'black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 ' +
    'chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff ' +
    'darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 ' +
    'darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 ' +
    'darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f ' +
    'darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 ' +
    'dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ' +
    'ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 ' +
    'honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa ' +
    'lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff ' +
    'lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 ' +
    'lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 ' +
    'lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 ' +
    'mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 ' +
    'mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 ' +
    'midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 ' +
    'oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa ' +
    'palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f ' +
    'pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f ' +
    'royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee ' +
    'sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa ' +
    'springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 ' +
    'violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32'
  )
    .split(' ')
    .map((pair) => pair.split(':') as [string, string]),
);

const hex2 = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0');

/** A CSS colour: concrete, `'current'`, `'none'`, or null when unparseable. */
function parseColor(v: string): Rgba | 'current' | 'none' | null {
  const s = v.trim().toLowerCase();
  if (s === 'none') return 'none';
  if (s === 'currentcolor') return 'current';
  if (s === 'transparent') return { color: '#000000', alpha: 0 };
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    return { color: '#' + h.slice(0, 6), alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(s);
  if (fn) {
    const args = fn[2]!.trim().split(/\s*[,/]\s*|\s+/);
    if (args.length !== 3 && args.length !== 4) return null;
    const a = args[3] === undefined ? 1 : alpha(args[3]);
    if (a === null) return null;
    const pct = (t: string) => (t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t));
    let rgb: number[];
    if (fn[1]!.startsWith('rgb')) {
      rgb = args.slice(0, 3).map((t) => (t.endsWith('%') ? pct(t) * 255 : Number(t)));
    } else {
      const hm = /^(-?[\d.]+(?:e[-+]?\d+)?)(deg|turn|rad|grad)?$/.exec(args[0]!);
      if (!hm) return null;
      const per: Record<string, number> = { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 };
      const hue = (((Number(hm[1]) * per[hm[2] ?? 'deg']!) % 360) + 360) % 360;
      const sat = Math.min(1, Math.max(0, pct(args[1]!)));
      const light = Math.min(1, Math.max(0, pct(args[2]!)));
      const k = sat * Math.min(light, 1 - light);
      const f = (n: number) => {
        const t = (n + hue / 30) % 12;
        return 255 * (light - k * Math.max(-1, Math.min(t - 3, 9 - t, 1)));
      };
      rgb = [f(0), f(8), f(4)];
    }
    if (!rgb.every(Number.isFinite)) return null;
    return { color: '#' + rgb.map(hex2).join(''), alpha: a };
  }
  const named = Object.hasOwn(NAMED, s) ? NAMED[s] : undefined;
  return named ? { color: '#' + named, alpha: 1 } : null;
}

// ---------------------------------------------------------------------------
// Paths

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const NUMBER = new RegExp(NUM, 'y');

/**
 * Rewrite path data so `parsePath` accepts it: arc flags may be packed
 * without separators (as optimizers write them), and, as in browsers, the
 * path is drawn up to its first error instead of not at all.
 */
function cleanPath(d: string): string {
  const out: string[] = [];
  let i = 0;
  let cmd = '';
  const sep = () => {
    while (i < d.length && ' \t\r\n,'.includes(d[i]!)) i++;
  };
  const number = (): number | null => {
    sep();
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(d);
    if (!m) return null;
    i = NUMBER.lastIndex;
    return Number(m[0]);
  };
  const flag = (): number | null => {
    sep();
    const c = d[i];
    if (c !== '0' && c !== '1') return null;
    i++;
    return Number(c);
  };
  for (;;) {
    sep();
    if (i >= d.length) break;
    const c = d[i]!;
    if (Object.hasOwn(ARGS, c.toLowerCase())) {
      i++;
      if (!out.length && c !== 'M' && c !== 'm') break;
      if (c === 'z' || c === 'Z') {
        out.push('Z');
        cmd = '';
        continue;
      }
      cmd = c;
    } else if (!cmd) break;
    const lower = cmd.toLowerCase();
    const args: number[] = [];
    for (let k = 0; k < ARGS[lower]!; k++) {
      const v = lower === 'a' && (k === 3 || k === 4) ? flag() : number();
      if (v === null) return out.join(' ');
      args.push(v);
    }
    out.push(cmd + args.join(' '));
    // Pairs after a move are lines.
    if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
  }
  return out.join(' ');
}

/** Path data as segments, with an explicit move after every close (PDF needs one before drawing on). */
function pathSegs(d: string | undefined): Seg[] {
  let segs: Seg[];
  try {
    segs = parsePath(cleanPath(d ?? ''));
  } catch {
    return [];
  }
  const out: Seg[] = [];
  let sx = 0;
  let sy = 0;
  let closed = false;
  for (const s of segs) {
    if (s.c === 'M') {
      sx = s.x;
      sy = s.y;
      closed = false;
    } else if (s.c === 'Z') closed = true;
    else if (closed) {
      out.push({ c: 'M', x: sx, y: sy });
      closed = false;
    }
    out.push(s);
  }
  return out;
}

const KAPPA = 0.5522847498;

function ellipseSegs(cx: number, cy: number, rx: number, ry: number): Seg[] {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    { c: 'M', x: cx + rx, y: cy },
    { c: 'C', x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry },
    { c: 'C', x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy },
    { c: 'C', x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry },
    { c: 'C', x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy },
    { c: 'Z' },
  ];
}

function rectSegs(x: number, y: number, w: number, h: number, rx: number, ry: number): Seg[] {
  if (!(rx > 0 && ry > 0))
    return [
      { c: 'M', x, y },
      { c: 'L', x: x + w, y },
      { c: 'L', x: x + w, y: y + h },
      { c: 'L', x, y: y + h },
      { c: 'Z' },
    ];
  const kx = rx * (1 - KAPPA);
  const ky = ry * (1 - KAPPA);
  const r = x + w;
  const b = y + h;
  return [
    { c: 'M', x: x + rx, y },
    { c: 'L', x: r - rx, y },
    { c: 'C', x1: r - kx, y1: y, x2: r, y2: y + ky, x: r, y: y + ry },
    { c: 'L', x: r, y: b - ry },
    { c: 'C', x1: r, y1: b - ky, x2: r - kx, y2: b, x: r - rx, y: b },
    { c: 'L', x: x + rx, y: b },
    { c: 'C', x1: x + kx, y1: b, x2: x, y2: b - ky, x, y: b - ry },
    { c: 'L', x, y: y + ry },
    { c: 'C', x1: x, y1: y + ky, x2: x + kx, y2: y, x: x + rx, y },
    { c: 'Z' },
  ];
}

function pointSegs(v: string | undefined, close: boolean): Seg[] {
  const n = [...(v ?? '').matchAll(new RegExp(NUM, 'g'))].map((m) => Number(m[0]));
  const segs: Seg[] = [];
  for (let k = 0; k + 1 < n.length; k += 2) segs.push({ c: k ? 'L' : 'M', x: n[k]!, y: n[k + 1]! });
  if (close && segs.length) segs.push({ c: 'Z' });
  return segs;
}

// ---------------------------------------------------------------------------
// Drawing

interface State {
  m: Matrix;
  /** Group opacity so far (opacity does not inherit, it composes). */
  opacity: number;
  fill: string;
  fillOpacity: number;
  evenOdd: boolean;
  stroke: string;
  strokeWidth: number;
  strokeOpacity: number;
  cap: 'butt' | 'round';
  join: 'miter' | 'round';
  dash: number[] | null;
  visible: boolean;
  color: Rgba | 'current';
  /** The viewport size, for percentages. */
  vw: number;
  vh: number;
  useDepth: number;
}

interface RawPart {
  segs: Seg[];
  fill?: VectorPaint;
  evenOdd?: boolean;
  stroke?: VectorStroke;
}

interface Ctx {
  ids: Map<string, XNode>;
  rules: Rule[];
  styles: WeakMap<XNode, Map<string, string>>;
  paths: WeakMap<XNode, Seg[]>;
  /** Elements being drawn, so a `use` cycle stops. */
  active: Set<XNode>;
  parts: RawPart[];
  coords: number;
  visits: number;
}

const DRAWN = new Set([
  'g',
  'a',
  'svg',
  'switch',
  'use',
  'symbol',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
]);

/** Specified values: attributes, then `<style>` rules by specificity, then the `style` attribute. */
function styleOf(node: XNode, ctx: Ctx): Map<string, string> {
  let out = ctx.styles.get(node);
  if (out) return out;
  out = new Map();
  for (const p of PROPS) {
    const v = node.attrs[p];
    if (v !== undefined && v.trim()) out.set(p, v.trim());
  }
  for (const r of ctx.rules) if (matches(r, node)) for (const [k, v] of r.decls) out.set(k, v);
  if (node.attrs.style) for (const [k, v] of declarations(node.attrs.style)) out.set(k, v);
  ctx.styles.set(node, out);
  return out;
}

function cascade(p: State, st: Map<string, string>): State {
  const s: State = { ...p };
  const diag = Math.sqrt((p.vw * p.vw + p.vh * p.vh) / 2);
  for (const [k, v] of st) {
    const lower = v.toLowerCase();
    if (lower === 'inherit') continue;
    switch (k) {
      case 'fill':
        s.fill = v;
        break;
      case 'stroke':
        s.stroke = v;
        break;
      case 'fill-opacity':
      case 'stroke-opacity':
      case 'opacity': {
        const a = alpha(v);
        if (a === null) break;
        if (k === 'opacity') s.opacity = p.opacity * a;
        else if (k === 'fill-opacity') s.fillOpacity = a;
        else s.strokeOpacity = a;
        break;
      }
      case 'fill-rule':
        if (lower === 'evenodd' || lower === 'nonzero') s.evenOdd = lower === 'evenodd';
        break;
      case 'stroke-width': {
        const w = length(v, diag);
        if (w !== null && w >= 0) s.strokeWidth = w;
        break;
      }
      case 'stroke-linecap':
        // Square caps become butt: close enough for decoration, and the app draws two cap styles.
        if (lower === 'round' || lower === 'butt' || lower === 'square') s.cap = lower === 'round' ? 'round' : 'butt';
        break;
      case 'stroke-linejoin':
        if (lower === 'round' || lower === 'bevel') s.join = 'round';
        else if (lower === 'miter' || lower === 'miter-clip' || lower === 'arcs') s.join = 'miter';
        break;
      case 'stroke-dasharray': {
        if (lower === 'none') {
          s.dash = null;
          break;
        }
        const d = v
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((t) => length(t, diag));
        if (!d.length || d.some((x) => x === null || x < 0) || !d.some((x) => x! > 0)) s.dash = null;
        else s.dash = (d.length % 2 ? [...d, ...d] : d) as number[];
        break;
      }
      case 'visibility':
        if (lower === 'visible' || lower === 'hidden' || lower === 'collapse') s.visible = lower === 'visible';
        break;
      case 'color': {
        const c = parseColor(v);
        if (c && c !== 'none' && c !== 'current') s.color = c;
        break;
      }
    }
  }
  return s;
}

/** A gradient's first stop, following `href` chains to the gradient that has stops. */
function firstStop(node: XNode | undefined, ctx: Ctx): XNode | null {
  const seen = new Set<XNode>();
  while (node && node.svg && (node.name === 'linearGradient' || node.name === 'radialGradient') && !seen.has(node)) {
    seen.add(node);
    const stop = node.children.find((c) => c.svg && c.name === 'stop');
    if (stop) return stop;
    node = ctx.ids.get(localRef(href(node)) ?? '');
  }
  return null;
}

function href(node: XNode): string | undefined {
  return node.attrs.href ?? node.attrs['xlink:href'];
}

/** The id of a same-document reference (`#id`), or null for anything external. */
function localRef(v: string | undefined): string | null {
  const m = /^\s*#(\S+)\s*$/.exec(v ?? '');
  return m ? m[1]! : null;
}

/** A paint property resolved against the element's `color`; null paints nothing. */
function resolvePaint(raw: string, color: Rgba | 'current', ctx: Ctx): Rgba | 'current' | null {
  const url = /^url\(\s*(['"]?)(.*?)\1\s*\)\s*(.*)$/i.exec(raw.trim());
  if (url) {
    // A gradient is approximated by its first stop: flat paints are all the renderers draw.
    const stop = firstStop(ctx.ids.get(localRef(url[2]) ?? ''), ctx);
    if (stop) {
      const st = styleOf(stop, ctx);
      const c = parseColor(st.get('stop-color') ?? 'black');
      const a = alpha(st.get('stop-opacity') ?? '1') ?? 1;
      const base = c === 'current' ? color : c && c !== 'none' ? c : null;
      if (!base) return null;
      return base === 'current' ? (a > 0 ? 'current' : null) : { color: base.color, alpha: base.alpha * a };
    }
    return url[3] ? resolvePaint(url[3], color, ctx) : null;
  }
  const c = parseColor(raw);
  if (c === 'current') return color;
  return c === 'none' ? null : c;
}

function paint(raw: string, opacity: number, s: State, ctx: Ctx): VectorPaint | undefined {
  const c = resolvePaint(raw, s.color, ctx);
  if (!c) return undefined;
  const o = round3(opacity * s.opacity * (c === 'current' ? 1 : c.alpha));
  if (!(o > 0)) return undefined;
  return { color: c === 'current' ? 'current' : c.color, opacity: o };
}

function emit(segs: Seg[], s: State, ctx: Ctx, canFill: boolean): void {
  if (!s.visible || !segs.some((x) => x.c === 'L' || x.c === 'C')) return;
  const fill = canFill ? paint(s.fill, s.fillOpacity, s, ctx) : undefined;
  let stroke: VectorStroke | undefined;
  const k = Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2]));
  const sp = paint(s.stroke, s.strokeOpacity, s, ctx);
  const width = round3(s.strokeWidth * k);
  if (sp && width > 0) {
    stroke = { ...sp, width, cap: s.cap, join: s.join };
    const dash = s.dash?.map((x) => round3(x * k));
    if (dash && dash.some((x) => x > 0)) stroke.dash = dash;
  }
  if (!fill && !stroke) return;
  for (const x of segs) ctx.coords += x.c === 'C' ? 6 : x.c === 'Z' ? 0 : 2;
  if (ctx.coords > MAX_COORDS || ctx.parts.length >= MAX_PARTS) throw tooComplex();
  const part: RawPart = { segs: transformSegs(segs, s.m) };
  if (fill) {
    part.fill = fill;
    if (s.evenOdd) part.evenOdd = true;
  }
  if (stroke) part.stroke = stroke;
  ctx.parts.push(part);
}

/** Whether a `switch` child's conditions hold (only English and no extensions are supported). */
function passes(node: XNode): boolean {
  if (node.attrs.requiredExtensions !== undefined) return false;
  const lang = node.attrs.systemLanguage;
  return lang === undefined || lang.split(',').some((l) => /^\s*en\b/i.test(l));
}

function walk(node: XNode, p: State, ctx: Ctx, size?: { w: number | null; h: number | null }): void {
  if (!node.svg || !DRAWN.has(node.name)) return;
  // A symbol is a template: only a `use` draws it.
  if (node.name === 'symbol' && !size) return;
  if (++ctx.visits > MAX_VISITS) throw tooComplex();
  if (ctx.active.has(node)) return;
  const st = styleOf(node, ctx);
  if (st.get('display')?.toLowerCase() === 'none') return;
  const s = cascade(p, st);
  s.m = mul(p.m, parseTransform(node.attrs.transform));
  ctx.active.add(node);
  try {
    draw(node, s, ctx, size);
  } finally {
    ctx.active.delete(node);
  }
}

function draw(node: XNode, s: State, ctx: Ctx, size?: { w: number | null; h: number | null }): void {
  const a = node.attrs;
  const diag = Math.sqrt((s.vw * s.vw + s.vh * s.vh) / 2);
  const lx = (v: string | undefined) => length(v, s.vw);
  const ly = (v: string | undefined) => length(v, s.vh);
  switch (node.name) {
    case 'g':
    case 'a':
      for (const c of node.children) walk(c, s, ctx);
      return;
    case 'switch': {
      const c = node.children.find((k) => k.svg && passes(k));
      if (c) walk(c, s, ctx);
      return;
    }
    case 'svg':
    case 'symbol': {
      const x = node.name === 'svg' ? (lx(a.x) ?? 0) : 0;
      const y = node.name === 'svg' ? (ly(a.y) ?? 0) : 0;
      const w = size?.w ?? lx(a.width) ?? s.vw;
      const h = size?.h ?? ly(a.height) ?? s.vh;
      if (!(w > 0 && h > 0)) return;
      const vb = parseViewBox(a.viewBox);
      const inner: State = {
        ...s,
        m: mul(s.m, mul(translate(x, y), vb ? fit(vb, w, h, a.preserveAspectRatio) : IDENTITY)),
        vw: vb ? vb.w : w,
        vh: vb ? vb.h : h,
      };
      for (const c of node.children) walk(c, inner, ctx);
      return;
    }
    case 'use': {
      if (s.useDepth >= MAX_USE_DEPTH) return;
      const target = ctx.ids.get(localRef(href(node)) ?? '');
      if (!target) return;
      const inner: State = { ...s, m: mul(s.m, translate(lx(a.x) ?? 0, ly(a.y) ?? 0)), useDepth: s.useDepth + 1 };
      const viewport = target.name === 'symbol' || target.name === 'svg';
      walk(target, inner, ctx, viewport ? { w: lx(a.width), h: ly(a.height) } : undefined);
      return;
    }
    case 'path': {
      let segs = ctx.paths.get(node);
      if (!segs) ctx.paths.set(node, (segs = pathSegs(a.d)));
      emit(segs, s, ctx, true);
      return;
    }
    case 'rect': {
      const w = lx(a.width) ?? 0;
      const h = ly(a.height) ?? 0;
      if (!(w > 0 && h > 0)) return;
      let rx = lx(a.rx);
      let ry = ly(a.ry);
      if (rx === null || rx < 0) rx = ry !== null && ry >= 0 ? ry : 0;
      if (ry === null || ry < 0) ry = rx;
      emit(rectSegs(lx(a.x) ?? 0, ly(a.y) ?? 0, w, h, Math.min(rx, w / 2), Math.min(ry, h / 2)), s, ctx, true);
      return;
    }
    case 'circle': {
      const r = length(a.r, diag) ?? 0;
      if (r > 0) emit(ellipseSegs(lx(a.cx) ?? 0, ly(a.cy) ?? 0, r, r), s, ctx, true);
      return;
    }
    case 'ellipse': {
      let rx = lx(a.rx);
      let ry = ly(a.ry);
      // SVG 2 `auto`: a missing radius takes the other one.
      rx ??= ry;
      ry ??= rx;
      if (rx !== null && ry !== null && rx > 0 && ry > 0)
        emit(ellipseSegs(lx(a.cx) ?? 0, ly(a.cy) ?? 0, rx, ry), s, ctx, true);
      return;
    }
    case 'line': {
      const segs: Seg[] = [
        { c: 'M', x: lx(a.x1) ?? 0, y: ly(a.y1) ?? 0 },
        { c: 'L', x: lx(a.x2) ?? 0, y: ly(a.y2) ?? 0 },
      ];
      // A line has no inside: it is only ever stroked.
      emit(segs, s, ctx, false);
      return;
    }
    case 'polyline':
    case 'polygon':
      emit(pointSegs(a.points, node.name === 'polygon'), s, ctx, true);
      return;
  }
}

function index(node: XNode, ctx: Ctx): void {
  if (node.svg) {
    const id = node.attrs.id;
    if (id !== undefined && !ctx.ids.has(id)) ctx.ids.set(id, node);
    if (node.name === 'style') {
      const type = node.attrs.type?.trim().toLowerCase();
      if (!type || type === 'text/css') parseCss(node.text, ctx.rules);
    }
  }
  for (const c of node.children) index(c, ctx);
}

/**
 * Read an SVG file as vector parts. Throws an Error with a short message
 * for the user when the file is not SVG, too large or complex, or draws
 * nothing.
 */
export function importSvg(source: string): Vector {
  if (source.length > MAX_SVG_BYTES || new TextEncoder().encode(source).length > MAX_SVG_BYTES)
    throw Error('This SVG is too large');
  const root = parseXml(source.replace(/^﻿/, ''));
  const ctx: Ctx = {
    ids: new Map(),
    rules: [],
    styles: new WeakMap(),
    paths: new WeakMap(),
    active: new Set(),
    parts: [],
    coords: 0,
    visits: 0,
  };
  index(root, ctx);
  // Lower specificity first, so later and more specific rules win.
  ctx.rules.sort((a, b) => a.specificity - b.specificity || a.order - b.order);

  const vb = parseViewBox(root.attrs.viewBox);
  const w = length(root.attrs.width, null);
  const h = length(root.attrs.height, null);
  const sized = !vb && w !== null && h !== null && w > 0 && h > 0;
  let width = vb ? vb.w : sized ? w : 100;
  let height = vb ? vb.h : sized ? h : 100;
  const base: State = {
    m: vb ? translate(-vb.x, -vb.y) : IDENTITY,
    opacity: 1,
    fill: 'black',
    fillOpacity: 1,
    evenOdd: false,
    stroke: 'none',
    strokeWidth: 1,
    strokeOpacity: 1,
    cap: 'butt',
    join: 'miter',
    dash: null,
    visible: true,
    color: 'current',
    vw: width,
    vh: height,
    useDepth: 0,
  };
  const st = styleOf(root, ctx);
  if (st.get('display')?.toLowerCase() !== 'none') {
    const s = cascade(base, st);
    for (const c of root.children) walk(c, s, ctx);
  }
  if (!ctx.parts.length) throw noShapes();

  let shift = IDENTITY;
  if (!vb && !sized) {
    // No size given: the drawing is as big as what it paints.
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of ctx.parts) {
      const pad = (p.stroke?.width ?? 0) / 2;
      for (const sg of p.segs) {
        if (sg.c === 'Z') continue;
        const pts = sg.c === 'C' ? [sg.x1, sg.y1, sg.x2, sg.y2, sg.x, sg.y] : [sg.x, sg.y];
        for (let k = 0; k < pts.length; k += 2) {
          x0 = Math.min(x0, pts[k]! - pad);
          x1 = Math.max(x1, pts[k]! + pad);
          y0 = Math.min(y0, pts[k + 1]! - pad);
          y1 = Math.max(y1, pts[k + 1]! + pad);
        }
      }
    }
    width = x1 - x0;
    height = y1 - y0;
    shift = translate(-x0, -y0);
  }
  width = round3(width);
  height = round3(height);
  if (!(width > 0 && height > 0)) throw noShapes();

  return {
    width,
    height,
    parts: ctx.parts.map(({ segs, ...paints }) => ({
      d: segsToPath(shift === IDENTITY ? segs : transformSegs(segs, shift)),
      ...paints,
    })),
  };
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const paintText = (p: VectorPaint) => (p.color === 'current' ? 'currentColor' : escape(p.color));

/**
 * The canonical, minimal SVG for a vector: one `<path>` per part with only
 * geometry and paint attributes. This is the stored form; `importSvg` reads
 * it back to the same vector.
 */
export function vectorToSvg(v: Vector): string {
  const w = num(v.width);
  const h = num(v.height);
  const paths = v.parts.map((p) => {
    const a = [`d="${escape(p.d)}"`];
    if (p.fill) {
      a.push(`fill="${paintText(p.fill)}"`);
      if (p.fill.opacity !== 1) a.push(`fill-opacity="${num(p.fill.opacity)}"`);
      if (p.evenOdd) a.push('fill-rule="evenodd"');
    } else a.push('fill="none"');
    const s = p.stroke;
    if (s) {
      a.push(`stroke="${paintText(s)}"`, `stroke-width="${num(s.width)}"`);
      if (s.opacity !== 1) a.push(`stroke-opacity="${num(s.opacity)}"`);
      if (s.cap === 'round') a.push('stroke-linecap="round"');
      if (s.join === 'round') a.push('stroke-linejoin="round"');
      if (s.dash?.length) a.push(`stroke-dasharray="${s.dash.map(num).join(' ')}"`);
    }
    return `<path ${a.join(' ')}/>`;
  });
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${paths.join('')}</svg>`;
}
