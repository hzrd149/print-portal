import { expect, test } from 'bun:test';
import type { RichText } from '../src/model.ts';
import { toHtml } from '../src/ui/richtext.ts';

test('toHtml escapes text and only emits known tags and alignments', () => {
  const crafted = [
    { type: 'p', align: 'left;"><img src=x onerror=alert(1)><p style="', runs: [{ text: '<b>"hi"</b> & \'you\'' }] },
    { type: 'script', align: 'center', runs: [{ text: 'x', bold: true }] },
    { type: 'quote', align: 'justify', runs: [] },
  ] as unknown as RichText;
  expect(toHtml(crafted)).toBe(
    '<p style="text-align: left;">&lt;b&gt;&quot;hi&quot;&lt;/b&gt; &amp; &#39;you&#39;</p>' +
      '<p style="text-align: center;"><b>x</b></p>' +
      '<blockquote style="text-align: justify;"><br></blockquote>',
  );
});
