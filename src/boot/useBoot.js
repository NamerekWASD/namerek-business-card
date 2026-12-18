import { useCallback, useEffect, useRef, useState } from 'react';
import { DEBUG_PANEL } from '../scene/effects/quality.js';
import {
  BOOT_CANVASES, BOOT_JOBS, BOOT_MIN_MS, FADE_MS, ARRIVE_MS, DARK_MS, fractionDone,
} from './plan.js';
import { runStops } from './stops.js';

// The state machine behind the boot screen. Four phases and three transitions,
// and the reason it is a hook rather than a `useState` in the variant is that
// two of those transitions are timers and one is a race — none of which belong
// in a component that also lays out a lift shaft.
//
// The progress *figure* is deliberately not React state: putting it through a
// `setState` would re-render the whole scene to switch on a lamp nobody else
// can see. So the fraction lives on a mutable object, `BootScreen` reads it
// when it gets a frame and writes the lamps straight to the DOM, and React only
// hears about the phase changes — of which there are three, ever.

/**
 * How long the screen waits on work that has stopped moving. Counted from the
 * last thing that got done and not from the start: a slow card that is still
 * linking is not a hang, and opening the doors on it would leave it to link the
 * rest on the frames somebody is watching.
 */
export const BOOT_MAX_MS = 8000;

/** How often the wait is looked at, and the most one look may add to it. */
const TICK_MS = 60;
const TICK_CAP_MS = 250;

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

/**
 * @typedef {'loading' | 'arrive' | 'dark' | 'fade' | 'done'} BootPhase
 */

/**
 * @returns {{
 *   phase: BootPhase,
 *   settle: (name: string) => void,
 *   join: (name: string, crew: import('./stops.js').Crew) => () => void,
 *   screen: {
 *     fraction: number, phase: BootPhase, t0: number,
 *     ride?: () => Promise<unknown>,
 *   },
 * }}
 */
export default function useBoot() {
  const jobs = BOOT_JOBS;

  const [phase, setPhase] = useState(/** @type {BootPhase} */ ('loading'));
  const settled = useRef(new Set());
  // Held on the loading phase, so the screen can actually be looked at. It is
  // over in under two seconds on a warm reload, and `useIntroClock` already
  // makes the argument for why that is not good enough: an animation you can
  // only ever watch at full speed is one you tune by guessing. `?boot` starts
  // held; `window.__boot` drives it from the console.
  const held = useRef(typeof location !== 'undefined' && location.search.includes('boot'));
  // What `BootScreen` reads every frame. One object, mutated in place, never
  // replaced — a fresh one would be a new prop and would re-render the screen.
  const screen = useRef({ fraction: 0, phase: /** @type {BootPhase} */ ('loading'), t0: now() });

  const enter = useCallback((next) => {
    screen.current.phase = next;
    setPhase(next);
  }, []);

  // How long nothing has got done, for `BOOT_MAX_MS`. Added up a tick at a time
  // rather than read off the clock: a main thread blocked for nine seconds is
  // busy, and the clock would call that a hang on the first tick after it.
  const quiet = useRef(0);

  const settle = useCallback((name) => {
    if (settled.current.has(name)) return;
    settled.current.add(name);
    quiet.current = 0;
  }, []);

  // The canvases, as they come up. They are children of this hook's component
  // but not of its React root, so there is no effect order to rely on.
  const crews = useRef(new Map());
  const join = useCallback((name, crew) => {
    const { phase: at } = screen.current;
    // A canvas rebuilt after the boot has nobody to wait for.
    if (at !== 'loading' && at !== 'arrive') { crew.release(); return () => {}; }
    crews.current.set(name, crew);
    return () => { if (crews.current.get(name) === crew) crews.current.delete(name); };
  }, []);

  // Fonts are their own job and nobody else's: `document.fonts.ready` is a
  // promise the browser hands out for free, and Archivo Black arriving after
  // the doors open reflows the floor selector — the same failure as a texture
  // popping in, one layer up.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) { settle('fonts'); return undefined; }
    let live = true;
    document.fonts.ready.then(() => { if (live) settle('fonts'); }, () => settle('fonts'));
    return () => { live = false; };
  }, [settle]);

  // The arrival begins at a stop with no work left, once every job has reported
  // *and* the screen has had its minimum time.
  useEffect(() => {
    if (phase !== 'loading') return undefined;
    let live = true;
    const shares = {};
    let shown = 0;
    let ticked = now();
    quiet.current = 0;
    const arrive = () => {
      if (!live) return;
      screen.current.fraction = 1;
      enter('arrive');
    };
    runStops({
      crews: () => (BOOT_CANVASES.every((name) => crews.current.has(name)) ? crews.current : null),
      live: () => live,
      due: () => !held.current && !document.hidden
        && fractionDone(settled.current, jobs) >= 1
        && now() - screen.current.t0 >= BOOT_MIN_MS,
      ride: () => screen.current.ride?.(),
      onStep: (name) => {
        quiet.current = 0;
        shares[name] = Math.max(shares[name] ?? 0, crews.current.get(name)?.share?.() ?? 0);
      },
      onIdle: settle,
      // Lamps are lit as the needle leaves, not as the work is done: their
      // strike is an animation too, and at a stop it would freeze half-lit.
      onDepart: () => {
        const done = fractionDone(settled.current, jobs, shares);
        if (done <= shown) return; // leaves a figure set through `__boot` alone
        shown = done;
        screen.current.fraction = done;
      },
    }).then((done) => { if (done) arrive(); }, arrive);

    const id = setInterval(() => {
      const since = now() - ticked;
      ticked += since;
      // A link opened in a background tab is the case this whole feature exists
      // for and the one it would otherwise miss completely. `requestAnimationFrame`
      // does not run in a hidden document, so the intro clock would not advance —
      // but these timers *do* run, so the screen would march through its phases to
      // an empty room and the visitor would arrive at a lit shaft with the doors
      // already open, having been shown none of it.
      //
      // So a hidden document holds the boot at the start and keeps pushing the
      // minimum-time mark along with it. The arrival begins when somebody is
      // actually there to see it.
      if (document.hidden) {
        screen.current.t0 = now();
        quiet.current = 0;
        return;
      }
      // The escape hatch. A lost WebGL context, a canvas that never comes up, a
      // font that never resolves — none of them should leave a visitor looking
      // at a black rectangle with a dial on it.
      quiet.current = held.current ? 0 : quiet.current + Math.min(since, TICK_CAP_MS);
      if (quiet.current >= BOOT_MAX_MS) arrive();
    }, TICK_MS);
    return () => { live = false; clearInterval(id); };
  }, [phase, enter, jobs, settle]);

  // The canvases go back to drawing for themselves once the needle is home and
  // the dial is going out. Until then a frame of theirs could still cost the
  // needle one of its own.
  useEffect(() => {
    if (phase === 'loading' || phase === 'arrive') return;
    for (const crew of crews.current.values()) crew.release();
    crews.current.clear();
  }, [phase]);

  useEffect(() => {
    if (phase !== 'arrive') return undefined;
    const id = setTimeout(() => enter('dark'), ARRIVE_MS);
    return () => clearTimeout(id);
  }, [phase, enter]);

  useEffect(() => {
    if (phase !== 'dark') return undefined;
    const id = setTimeout(() => enter('fade'), DARK_MS);
    return () => clearTimeout(id);
  }, [phase, enter]);

  useEffect(() => {
    if (phase !== 'fade') return undefined;
    const id = setTimeout(() => enter('done'), FADE_MS);
    return () => clearTimeout(id);
  }, [phase, enter]);

  // The same handle `__shots` and `__scenes` are: the app exposing its own
  // states rather than a harness trying to catch them mid-flight. Debug builds
  // only — it is a lever on the first thing a visitor sees.
  //
  //   window.__boot.hold()            // stay on the dial
  //   window.__boot.fraction = 0.4    // light the lamps that much work earns
  //   window.__boot.release()         // let it finish
  //   window.__boot.replay()          // from the top, without a reload
  useEffect(() => {
    if (!DEBUG_PANEL || typeof window === 'undefined') return undefined;
    window.__boot = {
      hold: () => { held.current = true; },
      release: () => { held.current = false; },
      replay: () => {
        held.current = false;
        settled.current = new Set();
        screen.current.fraction = 0;
        screen.current.t0 = now();
        // the canvases were let go when the first run ended, and have no work left
        for (const name of BOOT_CANVASES) {
          crews.current.set(name, { step: async () => false, finish: async () => {}, release() {} });
        }
        enter('loading');
      },
      get phase() { return screen.current.phase; },
      get fraction() { return screen.current.fraction; },
      set fraction(v) { screen.current.fraction = Math.min(1, Math.max(0, v)); },
    };
    return () => { delete window.__boot; };
  }, [enter]);

  return { phase, settle, join, screen: screen.current };
}
