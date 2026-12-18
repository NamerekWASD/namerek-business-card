import { describe, expect, it } from 'vitest';
import { DECKS } from '../lift/decks.js';
import { EXPRESS_MS, HOME_DEG, STEP_MS, STOPS, rideFrom } from './dial.js';

describe('the dial', () => {
  it('marks every floor of the building, ground floor first', () => {
    expect(STOPS.map((s) => s.tick)).toEqual(DECKS.map((d) => d.tick));
    expect(HOME_DEG).toBe(STOPS[0].deg);
  });

  it('spreads the floors evenly and symmetrically about the top', () => {
    const gaps = STOPS.slice(1).map((s, i) => s.deg - STOPS[i].deg);
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
    expect(STOPS[0].deg).toBeCloseTo(-STOPS[STOPS.length - 1].deg, 6);
  });
});

describe('the rides', () => {
  it('call at every floor in turn and come back to the ground', () => {
    const called = [];
    let at = 0;
    for (let i = 0; i < STOPS.length; i += 1) {
      const ride = rideFrom(at);
      expect(ride.deg).toBe(STOPS[ride.to].deg);
      called.push(ride.to);
      at = ride.to;
    }
    expect(called).toEqual([...STOPS.keys()].slice(1).concat(0));
  });

  it('take one floor at a time up and the whole building down', () => {
    expect(rideFrom(0).ms).toBe(STEP_MS);
    expect(rideFrom(STOPS.length - 1).ms).toBe(EXPRESS_MS);
  });
});
