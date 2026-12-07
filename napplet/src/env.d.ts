/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional server address prefilled on first open. */
  readonly VITE_PRINT_SERVER?: string;
  /** The web app invite links open; defaults to WEB_APP_URL in invite.ts. */
  readonly VITE_WEB_APP_URL?: string;
}
