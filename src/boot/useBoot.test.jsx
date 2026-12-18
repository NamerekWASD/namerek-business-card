// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import useBoot, { BOOT_MAX_MS } from './useBoot.js';
import { ARRIVE_MS, BOOT_MIN_MS } from './plan.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

/** A canvas with `steps` pieces of work of `ms` each. */
const crew = (steps, ms) => {
  let left = steps;
  return {
    release: vi.fn(),
    finish: vi.fn(async () => {}),
    step: async () => {
      if (left <= 0) return false;
      left -= 1;
      await new Promise((r) => { setTimeout(r, ms); });
      return true;
    },
  };
};

const boot = (shaft, near) => {
  const { result } = renderHook(() => useBoot());
  act(() => {
    result.current.screen.ride = () => new Promise((r) => { setTimeout(r, 300); });
    result.current.join('shaft', shaft);
    result.current.join('near', near);
    for (const job of ['fonts', 'tiles', 'mark']) result.current.settle(job);
  });
  return result;
};

describe('the boot', () => {
  it('arrives once the canvases are done, and lets them draw only when the needle is home', async () => {
    const [shaft, near] = [crew(2, 50), crew(1, 50)];
    const result = boot(shaft, near);
    await pass(BOOT_MIN_MS + 1500);
    expect(shaft.finish).toHaveBeenCalled();
    expect(result.current.phase).not.toBe('loading');
    await pass(ARRIVE_MS);
    expect(shaft.release).toHaveBeenCalled();
    expect(near.release).toHaveBeenCalled();
  });

  it('keeps the canvases still for the whole of the swing home', async () => {
    const [shaft, near] = [crew(0, 0), crew(0, 0)];
    const result = boot(shaft, near);
    while (result.current.phase === 'loading') await pass(20);
    expect(result.current.phase).toBe('arrive');
    expect(shaft.release).not.toHaveBeenCalled();
  });

  it('does not open on a slow card that is still getting through its work', async () => {
    const result = boot(crew(30, 700), crew(0, 0));
    await pass(BOOT_MAX_MS * 2);
    expect(result.current.phase).toBe('loading');
  });

  it('opens anyway once nothing has moved for long enough', async () => {
    const stuck = { release: vi.fn(), finish: async () => {}, step: () => new Promise(() => {}) };
    const result = boot(stuck, crew(0, 0));
    await pass(BOOT_MAX_MS - 500);
    expect(result.current.phase).toBe('loading');
    await pass(1000);
    expect(result.current.phase).toBe('arrive');
    await pass(ARRIVE_MS);
    expect(stuck.release).toHaveBeenCalled();
  });

  it('opens anyway when a canvas never comes up', async () => {
    const { result } = renderHook(() => useBoot());
    await pass(BOOT_MAX_MS + 500);
    expect(result.current.phase).not.toBe('loading');
  });
});
