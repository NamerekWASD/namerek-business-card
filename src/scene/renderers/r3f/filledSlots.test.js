import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, MeshStandardMaterial, Texture } from 'three';
import { BLANK, FILLED_SLOTS, installFilledSlots } from './filledSlots.js';

// three links one program per combination of occupied map slots, so a slot that
// is ever seen empty is another 300-480 ms link on a cold boot. Which one a
// material gets used to depend on whether its bake had landed yet.
describe('filled map slots', () => {
  installFilledSlots();

  it('hands a bare standard material the blank texture in every slot', () => {
    const material = new MeshStandardMaterial();
    for (const slot of FILLED_SLOTS) expect(material[slot], slot).toBe(BLANK);
  });

  it('keeps a real texture, and goes back to blank when it is taken away', () => {
    const grain = new Texture();
    const material = new MeshStandardMaterial({ map: grain });
    expect(material.map).toBe(grain);
    material.map = null;
    expect(material.map).toBe(BLANK);
    material.map = undefined;
    expect(material.map).toBe(BLANK);
  });

  it('holds each material\'s textures apart', () => {
    const a = new MeshStandardMaterial();
    const b = new MeshStandardMaterial();
    a.roughnessMap = new Texture();
    expect(b.roughnessMap).toBe(BLANK);
    expect(a.map).toBe(BLANK);
  });

  it('survives a clone', () => {
    const grain = new Texture();
    const copy = new MeshStandardMaterial({ map: grain }).clone();
    expect(copy.map).toBe(grain);
    expect(copy.emissiveMap).toBe(BLANK);
  });

  it('multiplies by exactly one', () => {
    expect([...BLANK.image.data]).toEqual([255, 255, 255, 255]);
  });

  it('leaves the unlit materials alone', () => {
    expect(new MeshBasicMaterial().map).toBe(null);
  });

  it('can be installed twice', () => {
    const grain = new Texture();
    const material = new MeshStandardMaterial({ map: grain });
    installFilledSlots();
    expect(material.map).toBe(grain);
  });
});
