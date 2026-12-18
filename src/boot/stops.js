// The boot's timetable: what the GPU does while the needle stands at a floor,
// and that it does nothing while the needle rides.
//
// A program link runs on the same GPU thread that draws the compositor's
// frames, for 300–480 ms apiece on ANGLE/D3D11, and nothing on a web page can
// move it to another one (NBC-118). So the freeze is not avoided, it is put
// where it cannot be seen: a needle standing at a floor looks the same frozen
// or not. Everything that links, uploads or draws goes through a stop; a ride
// starts only once the GPU has reported that stop's work finished.

/**
 * How long a stop goes on taking work, in ms. Time rather than a count of
 * programs: on a cold profile this is three or four of them, and on a warm one,
 * where a link is nearly free, the whole scene fits in a stop or two.
 */
export const STOP_WORK_MS = 900;

/** The shortest stop, so a floor with no work at it still reads as a stop. */
export const STOP_MIN_MS = 300;

const POLL_MS = 30;

/** @param {number} ms */
export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * One canvas's share of the boot.
 *
 * @typedef {{
 *   step: () => Promise<boolean>,
 *   finish: () => Promise<void>,
 *   release: () => void,
 * }} Crew
 * `step` does one small piece of GPU work and resolves when the GPU is through
 * with it, with whether there was any; `finish` is the last full draw; `release`
 * hands drawing back to the render loop.
 */

/**
 * Runs the boot from the first stop to the moment the needle may go home.
 *
 * @param {{
 *   crews: () => Map<string, Crew> | null,
 *   live: () => boolean,
 *   due: () => boolean,
 *   ride: () => Promise<unknown> | undefined,
 *   onStep: (name: string) => void,
 *   onIdle: (name: string) => void,
 *   onDepart: () => void,
 *   now?: () => number,
 *   wait?: (ms: number) => Promise<unknown>,
 * }} line `crews` is null until every canvas has joined; `due` is asked at a
 *   stop with no work left; `onIdle` names a canvas that had nothing to do
 * @returns {Promise<boolean>} true when it is time to arrive, false if `live`
 *   went false first
 */
export async function runStops({
  crews, live, due, ride, onStep, onIdle, onDepart,
  now = () => performance.now(), wait = sleep,
}) {
  // The canvases come up a few commits after the screen does, and making a
  // context and its environment map is GPU work too. Nothing rides before that.
  while (live() && !crews()) await wait(POLL_MS);

  while (live()) {
    const began = now();
    const spent = () => now() - began;

    let worked = true;
    while (worked && live() && spent() < STOP_WORK_MS) {
      worked = false;
      for (const [name, crew] of crews() ?? []) {
        if (await crew.step()) {
          worked = true;
          onStep(name);
        } else {
          onIdle(name);
        }
        if (!live()) return false;
        if (spent() >= STOP_WORK_MS) break;
      }
    }

    if (!worked && due()) {
      for (const [name, crew] of crews() ?? []) {
        await crew.finish();
        if (!live()) return false;
        onStep(name);
      }
      return true;
    }

    if (spent() < STOP_MIN_MS) await wait(STOP_MIN_MS - spent());
    if (!live()) return false;
    onDepart();
    await ride();
  }
  return false;
}
