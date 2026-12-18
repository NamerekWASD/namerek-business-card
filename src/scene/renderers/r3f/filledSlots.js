// ── no slot is ever empty ────────────────────────────────────────────────────
// three links one program per combination of the map slots a material occupies,
// and a standard program of this scene costs 300-480 ms to link on ANGLE/D3D11,
// on the same GPU thread that draws the boot screen. The combinations were also
// an accident of timing: every grain is baked asynchronously, so a material
// compiled flat, then again with its map, then again with the map as its
// emissive (NBC-118).
//
// So an empty slot reads back as a white texel. All three slots multiply, and
// multiplying by one changes nothing on screen; what changes is that a bake
// landing late swaps a texture in a program that already samples one.
//
// On the prototype, like the hook in `softLight.js`, so there is no call site
// to forget. R3F's `extend` is not an option: every `<Canvas>` registers three's
// own classes over it again.

import { DataTexture, MeshStandardMaterial } from 'three';

/** The slots this scene uses on some standard materials and not on others. */
export const FILLED_SLOTS = /** @type {const} */ (['map', 'emissiveMap', 'roughnessMap']);

/** One white texel, the same under either colour space. */
export const BLANK = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
BLANK.needsUpdate = true;

let installed = false;

/** Idempotent. Has to run before the first standard material is constructed. */
export function installFilledSlots() {
  if (installed) return;
  installed = true;

  for (const slot of FILLED_SLOTS) {
    const held = Symbol(slot);
    // `MeshStandardMaterial`'s constructor assigns `this.map = null`, and an
    // assignment goes through an accessor found on the prototype.
    Object.defineProperty(MeshStandardMaterial.prototype, slot, {
      configurable: true,
      get() { return this[held] ?? BLANK; },
      set(texture) { this[held] = texture; },
    });
  }
}
