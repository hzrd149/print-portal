// The guide as the app ships it: the same source file vite.config.ts publishes
// as build/context.md and llms.txt, bundled so copying works offline.
import source from './context.md?raw';
import { CONTEXT_PATH, siteUrl } from './prompts';

export const GUIDE_SOURCE = source;

/** This site's root URL: its origin plus Vite's base path, e.g. https://example.org/napplet-print-portal/. */
export function siteRoot(origin = window.location.origin, base = import.meta.env.BASE_URL): string {
  return siteUrl(origin, base).replace(/\/*$/, '/');
}

/** Where this site publishes the generic guide. */
export function hostedGuideUrl(root = siteRoot()): string {
  return siteUrl(root, CONTEXT_PATH);
}
