// Links into the AI app builders. Replit is the only one with a prompt prefill.
import LZString from 'lz-string';
import { REPLIT_MAX_PROMPT, REPLIT_URL } from './prompts';

/**
 * Opens Replit Agent with the prompt filled in, as Replit documents it:
 * `stack=Build` picks Agent, `prompt` is lz-string's URI-safe compression (its
 * alphabet needs no further escaping) and `referrer` names this site, its
 * origin plus base path.
 */
export function replitUrl(prompt: string, referrer: string): string {
  if (prompt.length > REPLIT_MAX_PROMPT) throw new RangeError('The prompt is too long for Replit');
  const compressed = LZString.compressToEncodedURIComponent(prompt);
  return `${REPLIT_URL}?stack=Build&prompt=${compressed}&referrer=${encodeURIComponent(referrer)}`;
}
