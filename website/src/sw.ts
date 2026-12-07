// The service worker: caches the app shell so the installed app opens offline,
// and receives "Share → Print Portal" (the Web Share Target POST). Shared files
// go into IndexedDB and the app opens on /app?share=<id> to stage them. Paths
// follow the worker's scope, so the site can live under a subfolder.
//
// An update waits: activating it drops the old build's chunks, which an open
// tab may still need, so the page asks the user first (src/lib/pwa.ts) and
// then posts SKIP_WAITING.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { putShare, shareFromForm } from './lib/print/shared';

// The app compiles against the DOM library, so declare just what is used here.
interface WorkerScope {
  __WB_MANIFEST: (string | { url: string; revision: string | null })[];
  registration: { scope: string };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'message', listener: (event: { data?: { type?: string } }) => void): void;
}

const sw = self as unknown as WorkerScope;
const scope = sw.registration.scope;
const at = (path: string) => new URL(path, scope);

sw.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void sw.skipWaiting();
});
clientsClaim();
cleanupOutdatedCaches();
// Written out in full: the build looks for `self.__WB_MANIFEST` to inject the file list.
precacheAndRoute((self as unknown as WorkerScope).__WB_MANIFEST);

// Every in-app address loads the cached shell; the router takes it from there.
// The published text files (the client-building guide and llms.txt) are not
// app routes, so opening them goes to the network.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/\.(md|txt)(\?|$)/] }));

const SHARE_PATH = at('app/share').pathname;

registerRoute(
  ({ url }) => url.pathname === SHARE_PATH,
  async ({ request }) => {
    try {
      const id = await putShare(await shareFromForm(await request.formData()));
      return Response.redirect(at(`app?share=${id}`).href, 303);
    } catch (e) {
      console.warn('Could not keep the shared files', e);
      return Response.redirect(at('app?share=missing').href, 303);
    }
  },
  'POST',
);
