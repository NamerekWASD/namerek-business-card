import { sleep } from './stops.js';
import { warmDraw } from './warmDraw.js';

// One canvas's GPU work, cut into pieces small enough to be done at a stop of
// the boot's needle — see `stops.js` for why it has to be.
//
// Three kinds of piece, in this order:
//
// 1. Links. `compile` walks whatever it is handed, so it is handed the
//    materials nobody has compiled yet and the walk is cut short once it has
//    started a couple of programs.
// 2. Warm draws, a slice of the scene at a time: buffers, textures and the
//    depth programs of the shadow pass, none of which a compile touches.
// 3. One last draw of everything, for whatever landed late.
//
// And between the pieces the canvas does not draw at all. The render loop would
// link every program the next frame needs, on whatever frame something asked
// for one, so `gl.render` ignores the scene until `release`.

/** Programs per piece. A stop takes as many pieces as fit in its time. */
export const LINK_BATCH = 2;

/** Meshes per warm draw. */
export const DRAW_BATCH = 120;

const POLL_MS = 8;

const drawable = (o) => o.isMesh || o.isPoints || o.isLine || o.isSprite;

/** Resolves once the GPU has executed everything issued so far. */
async function gpuIdle(ctx) {
  if (!ctx?.fenceSync) return;
  const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return;
  ctx.flush();
  while (!ctx.isContextLost() && ctx.getSyncParameter(sync, ctx.SYNC_STATUS) !== ctx.SIGNALED) {
    await sleep(POLL_MS);
  }
  ctx.deleteSync(sync);
}

/**
 * @param {{ gl: any, scene: any, camera: any, invalidate: () => void }} canvas
 * @returns {import('./stops.js').Crew & { share: () => number }}
 */
export function canvasCrew({ gl, scene, camera, invalidate }) {
  const ctx = gl.getContext?.();
  const render = gl.render;
  let held = true;
  let shadowed = false;
  // Only this scene's own frames are refused: the environment map is convolved
  // through the same method, with a scene of its own.
  gl.render = function gated(s, c) {
    if (!held || s !== scene) render.call(gl, s, c);
  };
  const renderer = { render: (s, c) => render.call(gl, s, c) };

  /** What each object was wearing when it was compiled. */
  const linked = new WeakMap();
  const drawn = new WeakSet();

  const all = () => {
    const out = [];
    scene.traverse((o) => { if (drawable(o) && o.material) out.push(o); });
    return out;
  };

  async function link(pending) {
    const before = new Set(gl.info.programs);
    const started = () => gl.info.programs.filter((p) => !before.has(p));
    const batch = {
      traverseVisible() {}, // where `compile` looks for lights; the scene has them
      traverse(fn) {
        for (const o of pending) {
          // Marked first, so a material that will not compile is not retried
          // for ever.
          linked.set(o, o.material);
          fn(o);
          if (started().length >= LINK_BATCH) return;
        }
      },
    };
    try {
      gl.compile(batch, camera, scene);
      const programs = started();
      while (!ctx?.isContextLost() && programs.some((p) => !p.isReady())) await sleep(POLL_MS);
      // "Ready" is the driver's half. Reading the result back is the other one,
      // and left alone it waits for the program's first draw.
      for (const p of programs) p.getUniforms();
    } catch {
      // A material the driver refuses is a reason to show the scene without
      // it, not to hold a black screen over it.
    }
    await gpuIdle(ctx);
  }

  async function step() {
    if (ctx?.isContextLost()) return false;
    const objects = all();

    const unlinked = objects.filter((o) => linked.get(o) !== o.material);
    if (unlinked.length) {
      await link(unlinked);
      return true;
    }

    const undrawn = objects.filter((o) => !drawn.has(o)).slice(0, DRAW_BATCH);
    if (undrawn.length) {
      for (const o of undrawn) drawn.add(o);
      // The first slice makes the shadow maps and links most of what draws
      // them. After that they are 24 cube faces a slice that `finish` is going
      // to draw over anyway, and dearer than the slice itself.
      const shadows = gl.shadowMap;
      const auto = shadows?.autoUpdate;
      if (shadows && shadowed) shadows.autoUpdate = false;
      shadowed = true;
      warmDraw(renderer, scene, camera, new Set(undrawn));
      if (shadows) shadows.autoUpdate = auto;
      await gpuIdle(ctx);
      return true;
    }
    return false;
  }

  return {
    step,
    async finish() {
      warmDraw(renderer, scene, camera);
      await gpuIdle(ctx);
    },
    release() {
      if (!held) return;
      held = false;
      gl.render = render;
      invalidate();
    },
    share() {
      const objects = all();
      if (!objects.length) return 0;
      let done = 0;
      for (const o of objects) done += (linked.get(o) === o.material ? 1 : 0) + (drawn.has(o) ? 1 : 0);
      return done / (2 * objects.length);
    },
  };
}
