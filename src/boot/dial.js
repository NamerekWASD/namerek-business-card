import { DECKS } from '../lift/decks.js';

// The floor indicator on the boot screen: a half-round dial like the one over
// an old lift's doors, with a needle that rides from floor to floor while the
// scene loads behind it.
//
// Each ride is one CSS transition on `transform`, started from script and then
// left alone: the boot is when the main thread is busiest, and a transition runs
// on the compositor while script is blocked. What can still freeze it is the GPU
// itself, so the GPU works only while the needle stands — see `stops.js`.

/** The artwork's own coordinates, and the needle's pivot inside them. */
export const VIEW_W = 400;
export const VIEW_H = 330;
export const PX = 200;
export const PY = 214;

/** Signal lamps along the foot of the plate, one per share of the work. */
export const LAMP_Y = 280;
export const LENS_R = 10.5;
const LAMP_PITCH = 46;

/** Centre of lamp `i` in a row of `count`, centred under the pivot. */
export function lampX(i, count) {
  return PX + (i - (count - 1) / 2) * LAMP_PITCH;
}

/** Degrees either side of straight up that the floor marks span. */
const HALF_SWEEP = 60;

/** One mark per floor, ground floor on the left, in the building's own order. */
export const STOPS = DECKS.map((deck, i) => ({
  tick: deck.tick,
  deg: -HALF_SWEEP + (2 * HALF_SWEEP * i) / (DECKS.length - 1),
}));

/** Where the needle rests: the ground floor, which is where the doors open. */
export const HOME_DEG = STOPS[0].deg;

// Up a floor at a time, then express back down. Short on purpose: nothing loads
// while the needle moves, so every one of these is added to the wait.
export const STEP_MS = 320;
export const EXPRESS_MS = 520;

// A travel that runs a hair past the mark and swings back: a needle on a
// spring, not a pointer drawn on a screen.
export const TRAVEL_EASE = 'cubic-bezier(0.5, 0, 0.25, 1.22)';

/**
 * The ride out of a floor: where it goes and how.
 *
 * @param {number} from index into `STOPS`
 * @returns {{ to: number, deg: number, ms: number, ease: string }}
 */
export function rideFrom(from) {
  const to = (from + 1) % STOPS.length;
  return to === 0
    ? { to, deg: STOPS[to].deg, ms: EXPRESS_MS, ease: 'ease-in-out' }
    : { to, deg: STOPS[to].deg, ms: STEP_MS, ease: TRAVEL_EASE };
}
