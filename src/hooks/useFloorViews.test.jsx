// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';

const DWELL = 1000;
const PROPS = { website: 'id', url: 'https://card.example.com/', referrer: 'https://www.linkedin.com/' };

let useFloorViews;
let track;

const views = () => track.mock.calls.map(([build]) => build(PROPS));
const ride = (floor = 0) => renderHook(({ at }) => useFloorViews(at), { initialProps: { at: floor } });

beforeEach(async () => {
  vi.useFakeTimers();
  // The floor last counted lives as long as the page does.
  vi.resetModules();
  ({ default: useFloorViews } = await import('./useFloorViews.js'));
  track = vi.fn();
  window.umami = { track };
});

afterEach(() => {
  cleanup();
  delete window.umami;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('useFloorViews', () => {
  it('leaves the arrival to the tracker, which counts the page itself', () => {
    ride();
    vi.advanceTimersByTime(DWELL * 2);
    expect(track).not.toHaveBeenCalled();
  });

  it('counts a floor as a page of its own, reached from the floor before it', () => {
    const { rerender } = ride();
    rerender({ at: 1 });
    vi.advanceTimersByTime(DWELL);
    rerender({ at: 3 });
    vi.advanceTimersByTime(DWELL);
    rerender({ at: 0 });
    vi.advanceTimersByTime(DWELL);
    expect(views()).toEqual([
      { website: 'id', url: '/#leistungen', referrer: '/' },
      { website: 'id', url: '/#kontakt', referrer: '/#leistungen' },
      { website: 'id', url: '/', referrer: '/#kontakt' },
    ]);
  });

  it('does not count the floors a scroll only passes', () => {
    const { rerender } = ride();
    for (const at of [1, 2, 3]) {
      rerender({ at });
      vi.advanceTimersByTime(DWELL / 4);
    }
    vi.advanceTimersByTime(DWELL);
    expect(views().map((view) => view.url)).toEqual(['/#kontakt']);
  });

  it('does not count a floor again when the visitor left and came straight back', () => {
    const { rerender } = ride();
    rerender({ at: 1 });
    vi.advanceTimersByTime(DWELL / 2);
    rerender({ at: 0 });
    vi.advanceTimersByTime(DWELL);
    expect(track).not.toHaveBeenCalled();
  });

  it('keeps counting from the same floor when the flat card takes over from the scene', () => {
    const scene = ride();
    scene.rerender({ at: 2 });
    vi.advanceTimersByTime(DWELL);
    scene.unmount();
    ride();
    vi.advanceTimersByTime(DWELL);
    expect(views().map((view) => view.url)).toEqual(['/#projekte', '/']);
  });

  it('holds a floor until the page has loaded, so it lands after the arrival', () => {
    delete window.umami;
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const { rerender } = ride();
    rerender({ at: 1 });
    vi.advanceTimersByTime(DWELL);
    window.umami = { track };
    readyState.mockReturnValue('complete');
    window.dispatchEvent(new Event('load'));
    expect(views().map((view) => view.url)).toEqual(['/#leistungen']);
  });

  it('is silent without a tracker: blocked, or not set up', () => {
    delete window.umami;
    const { rerender } = ride();
    rerender({ at: 1 });
    expect(() => vi.advanceTimersByTime(DWELL)).not.toThrow();
  });
});
