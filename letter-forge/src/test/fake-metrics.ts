import type { FaceRef } from '../fonts.ts';
import type { FontMetrics, MetricsProvider } from '../layout.ts';

/** A monospaced stand-in for real font metrics: every glyph half an em, a space a quarter. */
export function fakeMetrics(): MetricsProvider {
  const m: FontMetrics = {
    unitsPerEm: 1000,
    ascent: 800,
    descent: -200,
    underlinePosition: -100,
    underlineThickness: 50,
    measure: (text) => Array.from(text).map((c) => ({ advance: c === ' ' ? 250 : 500, kern: 0 })),
  };
  return { resolve: (font, bold, italic): FaceRef => ({ font, bold, italic }), metrics: () => m };
}
