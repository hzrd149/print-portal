import { describe, expect, test } from 'bun:test';
import { circlePath, ellipsePath } from '../src/art.ts';
import { importSvg, MAX_PARTS, MAX_SVG_BYTES, type Vector, vectorToSvg } from '../src/svg-import.ts';

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = (body: string, attrs = 'viewBox="0 0 100 100"') => `<svg ${NS} ${attrs}>${body}</svg>`;
const one = (body: string, attrs?: string) => {
  const v = importSvg(svg(body, attrs));
  expect(v.parts).toHaveLength(1);
  return v.parts[0]!;
};

const INKSCAPE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg width="20mm" height="10mm" viewBox="0 0 20 10" version="1.1" id="svg1"
   inkscape:version="1.3 (0e150ed6c4, 2023-07-21)" sodipodi:docname="sticker.svg"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
   xmlns="http://www.w3.org/2000/svg" xmlns:svg="http://www.w3.org/2000/svg"
   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#"
   xmlns:dc="http://purl.org/dc/elements/1.1/">
  <sodipodi:namedview id="namedview1" pagecolor="#ffffff" inkscape:document-units="mm">
    <inkscape:page x="0" y="0" width="20" height="10" id="page2"><svg:path d="M0 0L5 5"/></inkscape:page>
  </sodipodi:namedview>
  <defs id="defs1" />
  <metadata><rdf:RDF><cc:Work rdf:about=""><dc:title>Sticker &amp; seal</dc:title></cc:Work></rdf:RDF></metadata>
  <title>Sticker</title>
  <desc>A test</desc>
  <g inkscape:label="Layer 1" inkscape:groupmode="layer" id="layer1" transform="translate(-10,-5)">
    <path style="fill:#ff0000;fill-opacity:1;stroke:none" d="m 10,5 h 10 v 5 h -10 z" id="rect1" />
    <svg:path style="fill:none;stroke:#0000FF;stroke-width:0.5;stroke-linecap:round" d="M 10,5 L 30,15" />
  </g>
</svg>`;

const ILLUSTRATOR = `<?xml version="1.0" encoding="UTF-8"?>
<svg id="Layer_1" data-name="Layer 1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs><style>.cls-1{fill:#e94e1b;}.cls-2{fill:none;stroke:#1d1d1b;stroke-miterlimit:10;stroke-width:2px;}</style></defs>
  <rect class="cls-1" width="50" height="50"/>
  <line class="cls-2" x1="0" y1="60" x2="100" y2="60"/>
</svg>`;

describe('importSvg', () => {
  test('reads an Inkscape file, ignoring its own namespaces and metadata', () => {
    const v = importSvg(INKSCAPE);
    expect(v).toEqual({
      width: 20,
      height: 10,
      parts: [
        { d: 'M0 0L10 0L10 5L0 5Z', fill: { color: '#ff0000', opacity: 1 } },
        { d: 'M0 0L20 10', stroke: { color: '#0000ff', opacity: 1, width: 0.5, cap: 'round', join: 'miter' } },
      ],
    });
  });

  test('moves the viewBox origin to 0,0', () => {
    const v = importSvg(svg('<circle r="5"/>', 'viewBox="-5 -5 10 10"'));
    expect(v.width).toBe(10);
    expect(v.parts[0]!.d).toBe(circlePath(5, 5, 5));
  });

  test('takes a size in mm or inches without a viewBox', () => {
    const v = importSvg(svg('<rect width="96" height="48"/>', 'width="25.4mm" height="1in"'));
    expect(v.width).toBe(96);
    expect(v.height).toBe(96);
    expect(v.parts[0]!.d).toBe('M0 0L96 0L96 48L0 48Z');
  });

  test('takes the content bounds without any size', () => {
    const v = importSvg(svg('<rect x="10" y="20" width="5" height="5" stroke="red" stroke-width="2"/>', ''));
    expect(v.width).toBe(7);
    expect(v.height).toBe(7);
    expect(v.parts[0]!.d).toBe('M1 1L6 1L6 6L1 6Z');
  });

  test('draws rounded rects, clamping the radius', () => {
    const p = one('<rect x="0" y="0" width="10" height="10" rx="2"/>');
    expect(p.d.startsWith('M2 0L8 0C')).toBe(true);
    expect(p.d.match(/C/g)).toHaveLength(4);
    // A radius past half the side makes a circle.
    expect(one('<rect width="10" height="10" ry="20"/>').d).toBe(
      'M5 0L5 0C7.761 0 10 2.239 10 5L10 5C10 7.761 7.761 10 5 10L5 10C2.239 10 0 7.761 0 5L0 5C0 2.239 2.239 0 5 0Z',
    );
  });

  test('draws circles and ellipses like the built-in shapes', () => {
    expect(one('<circle cx="50" cy="40" r="10"/>').d).toBe(circlePath(50, 40, 10));
    expect(one('<ellipse cx="5" cy="5" rx="5" ry="2"/>').d).toBe(ellipsePath(5, 5, 5, 2));
    expect(importSvg(svg('<circle r="0"/><rect width="5" height="5"/>')).parts).toHaveLength(1);
  });

  test('turns arcs into cubics, packed flags included', () => {
    const a = one('<path d="M0 5 A5 5 0 0 1 10 5"/>').d;
    expect(a).toMatch(/^M0 5C[^C]* 5 0C[^C]* 10 5$/);
    expect(one('<path d="M0 5a5 5 0 0110 0"/>').d).toBe(a);
  });

  test('handles relative commands, H/V, S/T and Z then drawing on', () => {
    expect(one('<path d="m1 1 h2 v2 h-2 z l1 1"/>').d).toBe('M1 1L3 1L3 3L1 3ZM1 1L2 2');
    expect(one('<path d="M0 0 C1 0 2 1 2 2 S3 4 4 4"/>').d).toBe('M0 0C1 0 2 1 2 2C2 3 3 4 4 4');
    expect(one('<path d="M0 0 Q3 0 3 3 T6 6"/>').d).toBe('M0 0C2 0 3 1 3 3C3 5 4 6 6 6');
    // Drawn up to the first error, as browsers do.
    expect(one('<path d="M0 0L5 5L oops"/>').d).toBe('M0 0L5 5');
  });

  test('bakes transforms, scaling stroke widths and dashes', () => {
    const p = one(
      '<g transform="scale(2)"><path d="M0 0L10 0" fill="none" stroke="black" stroke-width="1" stroke-dasharray="1,2,3"/></g>',
    );
    expect(p.d).toBe('M0 0L20 0');
    expect(p.fill).toBeUndefined();
    expect(p.stroke).toEqual({
      color: '#000000',
      opacity: 1,
      width: 2,
      cap: 'butt',
      join: 'miter',
      dash: [2, 4, 6, 2, 4, 6],
    });
    expect(one('<rect width="10" height="10" transform="rotate(90 5 5)"/>').d).toBe('M10 0L10 10L0 10L0 0Z');
    expect(one('<rect width="10" height="10" transform="translate(5) skewX(45)"/>').d).toBe('M5 0L15 0L25 10L15 10Z');
    expect(one('<rect width="1" height="1" transform="matrix(1 0 0 1 3 4), scale(2)"/>').d).toBe('M3 4L5 4L5 6L3 6Z');
  });

  test('draws use references and symbols, refusing cycles and external links', () => {
    const v = importSvg(
      svg(`<defs><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol>
        <rect id="r" width="1" height="1" fill="blue"/></defs>
        <use href="#s" x="10" width="20" height="20"/>
        <use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#r" x="50" y="50" fill="red"/>
        <g id="loop"><use href="#loop"/></g>
        <use href="other.svg#r"/><use href="https://example.com/x.svg#r"/>`),
    );
    expect(v.parts).toEqual([
      { d: 'M10 0L30 0L30 20L10 20Z', fill: { color: '#000000', opacity: 1 } },
      { d: 'M50 50L51 50L51 51L50 51Z', fill: { color: '#0000ff', opacity: 1 } },
    ]);
  });

  test('applies Illustrator style classes', () => {
    const v = importSvg(ILLUSTRATOR);
    expect(v.parts).toEqual([
      { d: 'M0 0L50 0L50 50L0 50Z', fill: { color: '#e94e1b', opacity: 1 } },
      { d: 'M0 60L100 60', stroke: { color: '#1d1d1b', opacity: 1, width: 2, cap: 'butt', join: 'miter' } },
    ]);
  });

  test('orders CSS by specificity, below the style attribute', () => {
    const css =
      '<style>@media print { rect { fill: gray } } #x{fill:blue} .c{fill:red} rect{fill:green} a > b {fill:pink}</style>';
    const fill = (el: string) => one(css + el).fill!.color;
    expect(fill('<rect id="x" class="c" fill="yellow" width="1" height="1"/>')).toBe('#0000ff');
    expect(fill('<rect class="c" fill="yellow" width="1" height="1"/>')).toBe('#ff0000');
    expect(fill('<rect fill="yellow" width="1" height="1"/>')).toBe('#008000');
    expect(fill('<rect id="x" style="fill: #abc" width="1" height="1"/>')).toBe('#aabbcc');
    expect(one('<style>rect.c,circle{fill:teal}</style><rect class="c" width="1" height="1"/>').fill!.color).toBe(
      '#008080',
    );
  });

  test('inherits paints and multiplies opacity down the tree', () => {
    const p = one(
      '<g fill="red" opacity="0.5" stroke="blue" stroke-width="3"><g opacity="0.5" fill-opacity="50%"><rect width="1" height="1" stroke-opacity=".5"/></g></g>',
    );
    expect(p.fill).toEqual({ color: '#ff0000', opacity: 0.125 });
    expect(p.stroke).toEqual({ color: '#0000ff', opacity: 0.125, width: 3, cap: 'butt', join: 'miter' });
    expect(one('<rect width="1" height="1" fill="#ff000080"/>').fill!.opacity).toBe(0.502);
    expect(one('<rect width="1" height="1" fill="rgba(0, 128, 255, 0.25)"/>').fill).toEqual({
      color: '#0080ff',
      opacity: 0.25,
    });
    expect(one('<rect width="1" height="1" fill="hsl(120 100% 25%)"/>').fill!.color).toBe('#008000');
    expect(one('<rect width="1" height="1" fill="rgb(100%,0%,50%)" fill-rule="evenodd"/>')).toMatchObject({
      fill: { color: '#ff0080' },
      evenOdd: true,
    });
  });

  test('drops parts that paint nothing', () => {
    const v = importSvg(
      svg(
        '<rect width="1" height="1" fill="none"/><rect width="1" height="1" opacity="0"/><rect width="1" height="1" fill="transparent"/>' +
          '<rect width="1" height="1" fill="bogus"/><rect width="1" height="1" fill="url(#nothing)"/><rect width="2" height="2"/>',
      ),
    );
    expect(v.parts).toHaveLength(1);
  });

  test('keeps currentColor unless an ancestor sets a colour', () => {
    expect(one('<path fill="currentColor" d="M0 0L1 1L0 1Z"/>').fill).toEqual({ color: 'current', opacity: 1 });
    expect(one('<g color="#123456"><path fill="currentColor" d="M0 0L1 1L0 1Z"/></g>').fill!.color).toBe('#123456');
    expect(one('<g fill="currentColor"><path style="color:red" d="M0 0L1 1L0 1Z"/></g>').fill!.color).toBe('#ff0000');
  });

  test('approximates gradients by their first stop', () => {
    const p = one(`<defs xmlns:xlink="http://www.w3.org/1999/xlink">
      <linearGradient id="a"><stop offset="0" stop-color="#00ff00" stop-opacity=".5"/><stop offset="1" stop-color="red"/></linearGradient>
      <linearGradient id="b" xlink:href="#a" x1="0" x2="1"/>
      <pattern id="p" width="1" height="1"><rect width="1" height="1"/></pattern></defs>
      <rect width="1" height="1" fill="url(#b)"/><rect width="1" height="1" fill="url(#p)"/>`);
    expect(p.fill).toEqual({ color: '#00ff00', opacity: 0.5 });
    expect(one('<rect width="1" height="1" fill="url(#p) blue"/>').fill!.color).toBe('#0000ff');
  });

  test('skips hidden content', () => {
    const v = importSvg(
      svg(`<g style="display:none"><rect width="1" height="1"/></g><rect width="1" height="1" visibility="hidden"/>
        <g visibility="hidden"><rect width="3" height="3" visibility="visible"/></g>`),
    );
    expect(v.parts).toEqual([{ d: 'M0 0L3 0L3 3L0 3Z', fill: { color: '#000000', opacity: 1 } }]);
  });

  test('drops scripts, handlers, images, text and foreign content', () => {
    const v = importSvg(
      svg(
        `<script>alert(1)</script><script><![CDATA[alert(2)]]></script>
        <image href="https://evil.example/x.png" width="10" height="10"/>
        <foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>
        <text x="0" y="10">Hello</text>
        <a href="javascript:alert(3)"><rect width="10" height="10" onclick="alert(4)" onload="alert(5)"/></a>`,
        'viewBox="0 0 10 10" onload="alert(6)"',
      ),
    );
    const out = vectorToSvg(v);
    expect(out).toBe(
      `<svg ${NS} viewBox="0 0 10 10" width="10" height="10"><path d="M0 0L10 0L10 10L0 10Z" fill="#000000"/></svg>`,
    );
    expect(() => importSvg(svg('<text>Hi</text><image href="x.png"/>'))).toThrow('This SVG has no shapes to draw');
  });

  test('picks the first matching child of a switch', () => {
    const v = importSvg(
      svg(
        '<switch><foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" width="1" height="1"/>' +
          '<g><rect width="2" height="2"/></g><rect width="5" height="5"/></switch>',
      ),
    );
    expect(v.parts.map((p) => p.d)).toEqual(['M0 0L2 0L2 2L0 2Z']);
  });

  test('draws nested svg viewports', () => {
    expect(
      one('<svg x="10" y="10" width="20" height="10" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>').d,
    ).toBe('M15 10L25 10L25 20L15 20Z');
  });

  test('refuses entity declarations', () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><svg ${NS}><text>&b;</text></svg>`;
    expect(() => importSvg(bomb)).toThrow('This SVG declares entities, which are not allowed');
    // A plain DOCTYPE is fine.
    const plain = `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${svg('<rect width="1" height="1"/>')}`;
    expect(importSvg(plain).parts).toHaveLength(1);
    expect(() => importSvg(svg('<rect width="1" height="1"/>&nbsp;'))).toThrow('This SVG file is damaged');
  });

  test('refuses files that are not SVG', () => {
    expect(() => importSvg('')).toThrow('Not an SVG file');
    expect(() => importSvg('hello world')).toThrow('Not an SVG file');
    expect(() => importSvg('\x89PNG\r\n\x1a\n\0\0\0')).toThrow('Not an SVG file');
    expect(() => importSvg('<!DOCTYPE html><html><head><meta charset="utf-8"></head></html>')).toThrow(
      'Not an SVG file',
    );
    expect(() => importSvg(`<svg xmlns="http://www.w3.org/1999/xhtml"/>`)).toThrow('Not an SVG file');
    expect(() => importSvg(`<svg ${NS}><rect></svg>`)).toThrow('This SVG file is damaged');
  });

  test('refuses an SVG that draws nothing', () => {
    expect(() => importSvg(`<svg ${NS}/>`)).toThrow('This SVG has no shapes to draw');
    expect(() => importSvg(svg('<defs><rect id="r" width="1" height="1"/></defs>'))).toThrow(
      'This SVG has no shapes to draw',
    );
  });

  test('refuses files that are too large or complex', () => {
    expect(() => importSvg(svg(' '.repeat(MAX_SVG_BYTES)))).toThrow('This SVG is too large');
    const many = '<rect width="1" height="1"/>'.repeat(MAX_PARTS + 1);
    expect(() => importSvg(svg(many))).toThrow('This SVG is too complex');
    // Exponential use fan-out stops early.
    let defs = '<rect id="l0" width="1" height="1"/>';
    for (let i = 1; i <= 12; i++) defs += `<g id="l${i}">${`<use href="#l${i - 1}"/>`.repeat(10)}</g>`;
    expect(() => importSvg(svg(`<defs>${defs}</defs><use href="#l12"/>`))).toThrow('This SVG is too complex');
    let hidden = '<rect id="l0" width="1" height="1" fill="none"/>';
    for (let i = 1; i <= 12; i++) hidden += `<g id="l${i}">${`<use href="#l${i - 1}"/>`.repeat(10)}</g>`;
    expect(() => importSvg(svg(`<defs>${hidden}</defs><use href="#l12"/>`))).toThrow('This SVG is too complex');
    expect(() => importSvg(svg('<g>'.repeat(300) + '</g>'.repeat(300)))).toThrow('This SVG is too complex');
  });
});

describe('vectorToSvg', () => {
  const fixtures: Record<string, string> = {
    inkscape: INKSCAPE,
    illustrator: ILLUSTRATOR,
    current: svg('<path fill="currentColor" stroke="currentColor" stroke-opacity=".3" d="M0 0L1 1L0 1Z"/>'),
    arcs: svg(
      '<g transform="rotate(17 50 50) scale(1.3 0.7)"><path d="M10 50a40 30 20 1 0 60 0z" fill-rule="evenodd" fill="#123" stroke="#456" stroke-width="1.7" stroke-dasharray="3 1.5" stroke-linejoin="bevel"/></g>',
    ),
    shapes: svg(
      '<ellipse cx="30" cy="30" rx="20" ry="10" fill="rgba(10,20,30,.333)"/><polygon points="0,0 10,0 5,8"/><polyline points="0 0 10 10 20 0" fill="none" stroke="red" stroke-linecap="round"/>',
      'width="40" height="30" viewBox="5.5 2.25 80 60"',
    ),
    bounds: svg('<rect x="-3.3333" y="7" width="10" height="10" fill="blue" opacity="0.7777"/>', ''),
  };
  for (const [name, source] of Object.entries(fixtures)) {
    test(`round trips ${name}`, () => {
      const v: Vector = importSvg(source);
      const out = vectorToSvg(v);
      expect(importSvg(out)).toEqual(v);
      expect(vectorToSvg(importSvg(out))).toBe(out);
    });
  }
});
