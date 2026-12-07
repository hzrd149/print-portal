import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolKey } from '@/hooks/useTool';
import type { Job } from '../../../../napplet/src/protocol';
import { watchJobCache } from './watch';

const server = 'a'.repeat(64);
const user = 'u'.repeat(64);
const job = (status: string): Job => ({ id: 'j1', owner: user, printer: 'office', status, created: 1, options: '{}' });

describe('watchJobCache', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fires once when a polled job finishes, and patches the cached list', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const listKey = toolKey(server, user, 'jobs_list', { offset: 0 });
    qc.setQueryData(listKey, { jobs: [job('queued')] });

    const onFinish = vi.fn();
    const onActive = vi.fn();
    const stop = watchJobCache(qc, user, { onFinish, onActive });
    expect(onActive).toHaveBeenLastCalledWith([expect.objectContaining({ server, job: job('queued') })]);

    // The server answers jobs_get with these statuses, one per poll.
    const answers = ['queued', 'printing', 'completed', 'completed', 'completed'];
    const observer = new QueryObserver(qc, {
      queryKey: toolKey(server, user, 'jobs_get', { id: 'j1' }),
      queryFn: async () => job(answers.shift() ?? 'completed'),
      refetchInterval: 3000,
      refetchIntervalInBackground: true,
    });
    const unsubscribe = observer.subscribe(() => {});

    await vi.advanceTimersByTimeAsync(0);
    expect(onFinish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000); // printing
    expect(onFinish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000); // completed
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith({ server, job: job('completed') });
    await vi.advanceTimersByTimeAsync(6000); // completed twice more
    expect(onFinish).toHaveBeenCalledTimes(1);

    expect(qc.getQueryData<{ jobs: Job[] }>(listKey)?.jobs[0].status).toBe('completed');
    expect(onActive).toHaveBeenLastCalledWith([]);

    unsubscribe();
    stop();
  });

  it('ignores other accounts and jobs first seen finished', () => {
    const qc = new QueryClient();
    const onFinish = vi.fn();
    const stop = watchJobCache(qc, user, { onFinish });
    qc.setQueryData(toolKey(server, user, 'jobs_list', { offset: 0 }), { jobs: [job('completed')] });
    qc.setQueryData(toolKey(server, 'someone else', 'jobs_get', { id: 'j1' }), job('queued'));
    qc.setQueryData(toolKey(server, 'someone else', 'jobs_get', { id: 'j1' }), job('failed'));
    expect(onFinish).not.toHaveBeenCalled();
    stop();
  });

  it('after patching a list, refetches only the stats', () => {
    const qc = new QueryClient();
    const listKey = toolKey(server, user, 'jobs_list', { offset: 0 });
    const statsKey = toolKey(server, user, 'jobs_stats', { days: 30 });
    qc.setQueryData(listKey, { jobs: [job('queued')] });
    qc.setQueryData(statsKey, { today: 1 });
    const stop = watchJobCache(qc, user, { onFinish: () => {} });
    qc.setQueryData(toolKey(server, user, 'jobs_get', { id: 'j1' }), job('printing'));
    expect(qc.getQueryState(statsKey)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(listKey)?.isInvalidated).toBe(false);
    expect(qc.getQueryData<{ jobs: Job[] }>(listKey)?.jobs[0].status).toBe('printing');
    stop();
  });

  it('notices transitions seen through list refreshes too', () => {
    const qc = new QueryClient();
    const onFinish = vi.fn();
    const stop = watchJobCache(qc, user, { onFinish });
    const key = toolKey(server, user, 'jobs_list', { offset: 0 });
    qc.setQueryData(key, { jobs: [job('printing')] });
    qc.setQueryData(key, { jobs: [job('failed')] });
    qc.setQueryData(key, { jobs: [job('failed')] });
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0][0].job.status).toBe('failed');
    stop();
  });
});
