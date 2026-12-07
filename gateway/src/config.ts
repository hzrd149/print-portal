import { homedir } from 'node:os';
import { isAbsolute, join, resolve, win32 } from 'node:path';
import { parseArgs } from 'node:util';

export function defaultDataDir(
  service: boolean,
  platform = process.platform,
  env = process.env,
  home = homedir(),
): string {
  switch (platform) {
    case 'linux': {
      if (service) return '/var/lib/print-portal-gateway';
      const xdg = env.XDG_DATA_HOME;
      return join(xdg && isAbsolute(xdg) ? xdg : join(home, '.local/share'), 'print-portal-gateway');
    }
    case 'darwin':
      return join(service ? '/' : home, 'Library/Application Support/Print Portal Gateway');
    case 'win32': {
      const variable = service ? 'ProgramData' : 'LOCALAPPDATA';
      const base = env[variable];
      if (!base || !win32.isAbsolute(base)) throw new Error(`Set ${variable} or pass --data-dir.`);
      return win32.join(base, 'Print Portal Gateway');
    }
    default:
      throw new Error('No default data directory for this platform. Pass --data-dir.');
  }
}

function port(value: string, flag: string) {
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < 1 || number > 65535) throw new Error(`${flag} must be a port from 1 to 65535.`);
  return number;
}

export function readConfig(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      help: { type: 'boolean', short: 'h' },
      service: { type: 'boolean' },
      'data-dir': { type: 'string' },
      'ipp-port': { type: 'string', default: '8631' },
      'admin-port': { type: 'string', default: '8632' },
    },
  });
  if (values.help) return null;
  const ippPort = port(values['ipp-port'], '--ipp-port');
  const adminPort = port(values['admin-port'], '--admin-port');
  if (ippPort === adminPort) throw new Error('Choose different IPP and admin ports.');
  if (values['data-dir'] === '') throw new Error('--data-dir needs a directory.');
  return {
    ippPort,
    adminPort,
    dataDir: resolve(values['data-dir'] ?? defaultDataDir(!!values.service)),
  };
}
