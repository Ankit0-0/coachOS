import { describe, expect, it } from 'vitest';

import { withPending } from '@/lib/async-task';

function recorder() {
  const calls: boolean[] = [];
  return { calls, setPending: (pending: boolean) => calls.push(pending) };
}

describe('withPending', () => {
  it('sets pending around the task and returns its value', async () => {
    const { calls, setPending } = recorder();
    const result = await withPending(setPending, async () => {
      expect(calls).toEqual([true]);
      return 42;
    });
    expect(result).toBe(42);
    expect(calls).toEqual([true, false]);
  });

  it('clears pending and rethrows when the task fails', async () => {
    const { calls, setPending } = recorder();
    const failure = new Error('boom');
    await expect(withPending(setPending, async () => { throw failure; })).rejects.toBe(failure);
    expect(calls).toEqual([true, false]);
  });

  it('clears pending when the task returns early with undefined', async () => {
    const { calls, setPending } = recorder();
    await expect(withPending(setPending, async () => undefined)).resolves.toBeUndefined();
    expect(calls).toEqual([true, false]);
  });
});
