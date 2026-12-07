import { describe, expect, it } from 'vitest';
import LZString from 'lz-string';
import { replitUrl } from './builders';
import { GUIDE_SOURCE, hostedGuideUrl, siteRoot } from './guide';
import {
  GENERIC_SERVER,
  PUBLIC_GUIDE_URL,
  PUBLIC_SITE,
  REPLIT_MAX_PROMPT,
  SERVER_PLACEHOLDER,
  fillServer,
  fullContext,
  inlinePrompt,
  linkedPrompt,
  llmsText,
  replitPrompt,
} from './prompts';

const NPROFILE = 'nprofile1qqsexample';
const GUIDE_URL = 'https://example.org/napplet-print-portal/build/context.md';

/** The prompt a Replit link carries, decompressed the way Replit does. */
function replitPromptOf(url: string) {
  const parsed = new URL(url);
  // URLSearchParams turns the raw '+' of lz-string's alphabet into a space; lz-string maps it back.
  return LZString.decompressFromEncodedURIComponent(parsed.searchParams.get('prompt') ?? '');
}

describe('the guide source', () => {
  it('has exactly one server placeholder and stays readable in size', () => {
    expect(GUIDE_SOURCE.split(SERVER_PLACEHOLDER)).toHaveLength(2);
    expect(GUIDE_SOURCE.length).toBeLessThan(15_000);
  });
});

describe('filling the server address', () => {
  it('puts the nprofile in, in backticks', () => {
    const context = fullContext(GUIDE_SOURCE, NPROFILE);
    expect(context).toContain(`Server address: \`${NPROFILE}\``);
    expect(context).not.toContain(SERVER_PLACEHOLDER);
  });

  it('keeps the generic text when the address is left out', () => {
    for (const text of [fullContext(GUIDE_SOURCE), inlinePrompt(), linkedPrompt(null)]) {
      expect(text).toContain(GENERIC_SERVER);
      expect(text).not.toContain(SERVER_PLACEHOLDER);
      expect(text).not.toContain('nprofile1');
    }
    expect(fillServer(`a ${SERVER_PLACEHOLDER} b ${SERVER_PLACEHOLDER}`, '')).toBe(
      `a ${GENERIC_SERVER} b ${GENERIC_SERVER}`,
    );
  });

  it('links the hosted guide from the short prompt and inlines the essentials in the other', () => {
    const linked = linkedPrompt(NPROFILE);
    expect(PUBLIC_SITE).toBe('https://print-portal.ink/');
    expect(PUBLIC_GUIDE_URL).toBe('https://print-portal.ink/build/context.md');
    expect(linked).toContain(PUBLIC_GUIDE_URL);
    expect(linkedPrompt(NPROFILE, GUIDE_URL)).toContain(GUIDE_URL);
    expect(linked).toContain(NPROFILE);
    expect(linked.length).toBeLessThan(1_500);
    const inline = inlinePrompt(NPROFILE);
    expect(inline).not.toContain('http');
    expect(inline).toContain('kind 21316');
    expect(inline).toContain(NPROFILE);
  });

  it('publishes llms.txt as an index plus the generic guide', () => {
    const text = llmsText(GUIDE_SOURCE);
    expect(text.startsWith('# Print Portal\n\n> ')).toBe(true);
    expect(text).toContain(`](${PUBLIC_GUIDE_URL})`);
    expect(text).not.toContain('github.io');
    expect(text).toContain(fullContext(GUIDE_SOURCE));
  });
});

describe('site URLs', () => {
  it('follows the base path', () => {
    expect(siteRoot('https://example.org', '/')).toBe('https://example.org/');
    expect(siteRoot('https://example.org', '/napplet-print-portal/')).toBe('https://example.org/napplet-print-portal/');
    expect(hostedGuideUrl('https://example.org/napplet-print-portal/')).toBe(GUIDE_URL);
  });
});

describe('replitUrl', () => {
  it('round-trips the prompt and passes the referrer through', () => {
    const prompt = replitPrompt(GUIDE_SOURCE, NPROFILE);
    const url = replitUrl(prompt, 'https://example.org/napplet-print-portal/');
    expect(url.startsWith('https://replit.com/?stack=Build&prompt=')).toBe(true);
    expect(replitPromptOf(url)).toBe(prompt);
    expect(new URL(url).searchParams.get('referrer')).toBe('https://example.org/napplet-print-portal/');
    expect(prompt).toContain(`Server address: \`${NPROFILE}\``);
  });

  it('refuses a prompt over Replit’s limit', () => {
    expect(() => replitUrl('x'.repeat(REPLIT_MAX_PROMPT + 1), 'https://example.org/')).toThrow(RangeError);
  });
});
