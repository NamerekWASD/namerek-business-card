import { describe, expect, it } from 'vitest';
import { STOP_MIN_MS, STOP_WORK_MS, runStops } from './stops.js';

// The contract the boot screen rests on: the GPU works while the needle stands
// and does nothing while it rides. Run here on a clock that only moves when
// something in the timetable takes time.

const RIDE = 320;

/** A canvas with `steps` pieces of work, each costing `cost` ms. */
function rig({ shaft = 0, near = 0, cost = 100, isDue = () => true, live = () => true } = {}) {
  let t = 0;
  let riding = false;
  const log = [];
  const crew = (name, steps) => {
    let left = steps;
    const spend = async (what) => {
      expect(riding).toBe(false);
      t += cost;
      await null;
      expect(riding).toBe(false);
      log.push(`${what}:${name}`);
    };
    return {
      step: async () => {
        if (left === 0) return false;
        left -= 1;
        await spend('step');
        return true;
      },
      finish: () => spend('finish'),
      release: () => {},
    };
  };
  const crews = new Map([['shaft', crew('shaft', shaft)], ['near', crew('near', near)]]);
  const idle = new Set();
  const stops = [];
  let stoodSince = 0;
  return {
    log, idle, stops, time: () => t, crews,
    line: {
      crews: () => crews,
      live,
      due: () => isDue(t),
      ride: async () => {
        stops.push(t - stoodSince);
        riding = true;
        await null;
        t += RIDE;
        riding = false;
        stoodSince = t;
        log.push('ride');
      },
      onStep: () => {},
      onIdle: (name) => idle.add(name),
      onDepart: () => log.push('depart'),
      now: () => t,
      wait: async (ms) => { t += ms; },
    },
  };
}

describe('the stops', () => {
  it('does every piece of work at a stop and none of it on a ride', async () => {
    const r = rig({ shaft: 14, near: 9 });
    expect(await runStops(r.line)).toBe(true);
    expect(r.log.filter((x) => x === 'step:shaft')).toHaveLength(14);
    expect(r.log.filter((x) => x === 'step:near')).toHaveLength(9);
    expect(r.log.filter((x) => x === 'ride').length).toBeGreaterThan(0);
    // the assertions on `riding` are inside the crew
  });

  it('keeps a stop to its budget and one piece over', async () => {
    const r = rig({ shaft: 20, near: 20, cost: 350 });
    await runStops(r.line);
    for (const stop of r.stops) expect(stop).toBeLessThan(STOP_WORK_MS + 350);
    // three pieces, not one: a ride per program would double the boot
    expect(r.stops[0]).toBe(350 * 3);
  });

  it('finishes a warm boot without riding the building for show', async () => {
    const r = rig({ shaft: 10, near: 6, cost: 12 });
    await runStops(r.line);
    expect(r.log).not.toContain('ride');
  });

  it('goes on riding while it waits for something that is not the GPU', async () => {
    const r = rig({ isDue: (t) => t > 2000 });
    expect(await runStops(r.line)).toBe(true);
    expect(r.stops.length).toBeGreaterThan(2);
    for (const stop of r.stops) expect(stop).toBe(STOP_MIN_MS);
    expect([...r.idle]).toEqual(['shaft', 'near']);
  });

  it('ends on the last full draw of both canvases, with the needle standing', async () => {
    const r = rig({ shaft: 12, near: 2 });
    await runStops(r.line);
    expect(r.log.slice(-2)).toEqual(['finish:shaft', 'finish:near']);
  });

  it('waits at the first floor until both canvases have joined', async () => {
    const r = rig({ shaft: 1 });
    let asked = 0;
    const crews = () => { asked += 1; return asked < 5 ? null : r.crews; };
    await runStops({ ...r.line, crews });
    expect(r.log[0]).toBe('step:shaft');
  });

  it('stops where it is once the boot has gone on without it', async () => {
    let n = 0;
    const r = rig({ shaft: 100, near: 100, live: () => { n += 1; return n < 8; } });
    expect(await runStops(r.line)).toBe(false);
    expect(r.log).not.toContain('finish:shaft');
  });
});
