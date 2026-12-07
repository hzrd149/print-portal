// Public links used across the landing page and the site footer.
import { NAPPLET_NADDR, PAJA_URL } from '../../../../napplet/src/intent';

export const REPO_URL = 'https://github.com/hzrd149/napplet-print-portal';
export const README_URL = `${REPO_URL}#readme`;
export const DOCKER_GUIDE_URL = `${REPO_URL}#run-with-docker`;
export const COMPOSE_URL = 'https://raw.githubusercontent.com/hzrd149/napplet-print-portal/master/compose.yaml';
export const SPEC_URL = `${REPO_URL}/blob/master/specs/cvm-print-portal.md`;
export const IMAGE = 'ghcr.io/hzrd149/napplet-print-portal';
/** The WebXR print station, a route of this site. */
export const VR_PATH = '/vr';
/** The published napplet, opened in the hosted Kehto Paja runtime. */
export const NAPPLET_URL = `${PAJA_URL}?naddr=${NAPPLET_NADDR}`;

/** The landing page's sections, in page order, for the nav and the footer. */
export const SECTIONS = [
  { id: 'privacy', label: 'Privacy' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'features', label: 'Features' },
  { id: 'self-host', label: 'Self-host' },
  { id: 'clients', label: 'Clients' },
  { id: 'gateway', label: 'Gateway' },
  { id: 'build', label: 'Build your own' },
  { id: 'faq', label: 'FAQ' },
] as const;
