import { expect, test } from 'bun:test';
import { defaultDataDir, readConfig } from '../src/config.ts';

test('desktop and service roots use the platform data location', () => {
  expect(defaultDataDir(false, 'linux', { XDG_DATA_HOME: '/storage' }, '/home/operator')).toBe(
    '/storage/print-portal-gateway',
  );
  expect(defaultDataDir(false, 'linux', { XDG_DATA_HOME: 'relative' }, '/home/operator')).toBe(
    '/home/operator/.local/share/print-portal-gateway',
  );
  expect(defaultDataDir(true, 'linux')).toBe('/var/lib/print-portal-gateway');
  expect(defaultDataDir(false, 'darwin', {}, '/Users/operator')).toBe(
    '/Users/operator/Library/Application Support/Print Portal Gateway',
  );
  expect(defaultDataDir(true, 'darwin')).toBe('/Library/Application Support/Print Portal Gateway');
  expect(defaultDataDir(false, 'win32', { LOCALAPPDATA: 'D:\\local' })).toBe('D:\\local\\Print Portal Gateway');
  expect(defaultDataDir(true, 'win32', { ProgramData: 'D:\\data' })).toBe('D:\\data\\Print Portal Gateway');
});

test('explicit overrides win and invalid listener configuration is rejected', () => {
  expect(readConfig(['--data-dir', '/gateway', '--service', '--ipp-port', '9631', '--admin-port', '9632'])).toEqual({
    dataDir: '/gateway',
    ippPort: 9631,
    adminPort: 9632,
  });
  for (const args of [
    ['--ipp-port', '8632'],
    ['--ipp-port', '0'],
    ['--admin-port', '65536'],
    ['--host', '0.0.0.0'],
  ])
    expect(() => readConfig(args)).toThrow();
  expect(readConfig(['--help'])).toBeNull();
});
