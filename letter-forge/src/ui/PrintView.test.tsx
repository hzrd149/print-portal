import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { emptyLetter } from '../model.ts';
import { EditorProvider } from './store';

// No cvm, identity or outbox: the shell cannot reach print servers.
vi.hoisted(() => {
  (window as Window & { napplet?: unknown }).napplet = { storage: {} };
});
vi.mock('@napplet/sdk', () => ({ identity: { getPublicKey: async () => '' } }));
vi.mock('../render/SideSvg.tsx', async (importOriginal) => {
  const { fakeMetrics } = await import('../test/fake-metrics');
  const metrics = fakeMetrics();
  return { ...(await importOriginal<object>()), useLetterMetrics: () => metrics };
});

const { PrintView } = await import('./PrintView');

describe('PrintView', () => {
  it('offers the browser and Download PDF, but no print server without NAP-CVM', () => {
    const letter = emptyLetter();
    letter.outside.elements.push({
      id: 'qr1',
      kind: 'qr',
      data: 'nostr:npub1',
      color: '#000000',
      background: null,
      x: 1,
      y: 100,
      width: 20,
      height: 20,
      rotation: 0,
    });
    render(
      <EditorProvider initial={letter}>
        <PrintView onDesign={() => {}} />
      </EditorProvider>,
    );
    expect(screen.queryByRole('region', { name: 'Print server' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: "This device's printer" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeInTheDocument();
    // The QR code 1 mm from the edge is inside the assumed 6.35 mm strip.
    expect(screen.getByRole('button', { name: 'QR code' })).toBeInTheDocument();
    expect(screen.getByText(/assuming 6.35 mm/)).toBeInTheDocument();
  });
});
