import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EventStore } from 'applesauce-core';
import { EventStoreProvider } from 'applesauce-react/providers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AddAccountDialog } from './AddAccountDialog';

// cmdk measures its list and scrolls items into view; the test DOM may have neither.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= function () {};

const BOB = 'b'.repeat(64);

function renderDialog(fetcher: typeof fetch, open = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = { queues: ['office'], existing: new Set<string>(), onAdd: vi.fn(async () => {}), fetcher };
  const ui = (isOpen: boolean) => (
    <QueryClientProvider client={queryClient}>
      <EventStoreProvider eventStore={new EventStore()}>
        <TooltipProvider>
          <AddAccountDialog open={isOpen} onOpenChange={() => {}} {...props} />
        </TooltipProvider>
      </EventStoreProvider>
    </QueryClientProvider>
  );
  const view = render(ui(open));
  return { ...view, rerender: (isOpen: boolean) => view.rerender(ui(isOpen)) };
}

const answer = (key: string) =>
  new Response(JSON.stringify({ names: { bob: key } }), { headers: { 'content-type': 'application/json' } });

describe('AddAccountDialog', () => {
  it('drops a NIP-05 answer that arrives after the query changed', async () => {
    const user = userEvent.setup();
    let reply!: (r: Response) => void;
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((_url: string, init?: RequestInit) => {
      signals.push(init!.signal!);
      return new Promise<Response>((resolve) => (reply = resolve));
    }) as unknown as typeof fetch;
    renderDialog(fetcher);
    const input = screen.getByRole('combobox', { name: 'Find a person' });
    await user.type(input, 'bob@example.com');
    await user.click(await screen.findByRole('option', { name: /Look up bob@example.com/ }));
    expect(fetcher).toHaveBeenCalledOnce();

    await user.type(input, 'x');
    expect(signals[0].aborted).toBe(true);
    reply(answer(BOB));
    await new Promise((r) => setTimeout(r, 20));
    // Still searching: the late answer picked nobody.
    expect(screen.getByRole('heading', { name: 'Add an account' })).toBeInTheDocument();
  });

  it('picks the person a NIP-05 address names, and starts over once closed', async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async () => answer(BOB)) as unknown as typeof fetch;
    const view = renderDialog(fetcher);
    await user.type(screen.getByRole('combobox', { name: 'Find a person' }), 'bob@example.com');
    await user.click(await screen.findByRole('option', { name: /Look up bob@example.com/ }));
    expect(await screen.findByRole('heading', { name: 'Add this account' })).toBeInTheDocument();

    // Closed from outside and opened again: back to the search.
    view.rerender(false);
    view.rerender(true);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Add an account' })).toBeInTheDocument());
  });
});
