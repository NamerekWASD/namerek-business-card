import { describe, expect, it, vi } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { bounceAlbedo } from './Room.jsx';

// The component is not what this file is about, and mounting it wants a canvas.
vi.mock('@react-three/fiber', () => ({ useThree: () => null }));

// A grain lands a commit or two after its material was made and lifts the
// colour to make up for the tile's mean. Whether the bounce follows that lift
// is a level somebody dialled, so both answers are pinned here (NBC-118).
describe('bounceAlbedo', () => {
  it('keeps the colour a fitting was first seen with', () => {
    const material = new MeshStandardMaterial({ color: '#404040' });
    const first = bounceAlbedo(material).getHex();
    material.color.set('#606060');
    expect(bounceAlbedo(material).getHex()).toBe(first);
  });

  it('follows the colour on a plane that asks for it', () => {
    const material = new MeshStandardMaterial({ color: '#404040' });
    material.userData.liveAlbedo = true;
    bounceAlbedo(material);
    material.color.set('#606060');
    expect(bounceAlbedo(material).getHex()).toBe(0x606060);
  });
});
