// The server's version, from server/package.json (bumped by each release).
import pkg from '../package.json' with { type: 'json' };

export const VERSION: string = pkg.version;
