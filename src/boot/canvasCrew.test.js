import { describe, expect, it, vi } from 'vitest';
import { DRAW_BATCH, LINK_BATCH, canvasCrew } from './canvasCrew.js';

/** A renderer that keeps a program per distinct `material.kind`, as three does. */
function fakeGl() {
  const programs = [];
  const real = vi.fn();
  return {
    real,
    info: { programs },
    render: real,
    compile: vi.fn((batch) => batch.traverse((o) => {
      if (o.material.kind === 'broken') throw new Error('will not compile');
      if (programs.some((p) => p.kind === o.material.kind)) return;
      programs.push({ kind: o.material.kind, isReady: () => true, getUniforms: vi.fn() });
    })),
  };
}

const mesh = (kind) => ({
  isMesh: true, frustumCulled: true, material: { kind }, layers: { mask: 1 },
});

const fakeScene = (nodes) => ({
  nodes,
  traverse(fn) { fn(this); this.nodes.forEach(fn); },
});

const rig = (nodes) => {
  const gl = fakeGl();
  const scene = fakeScene(nodes);
  const invalidate = vi.fn();
  return { gl, scene, invalidate, crew: canvasCrew({ gl, scene, camera: {}, invalidate }) };
};

describe('a canvas under the boot screen', () => {
  it('draws nothing the render loop asks for until it is released', () => {
    const { gl, scene, crew, invalidate } = rig([mesh('a')]);
    gl.render(scene, {});
    expect(gl.real).not.toHaveBeenCalled();
    crew.release();
    expect(invalidate).toHaveBeenCalledTimes(1);
    gl.render(scene, {});
    expect(gl.real).toHaveBeenCalledTimes(1);
  });

  it('lets through a render of some other scene, such as the environment map', () => {
    const { gl } = rig([]);
    gl.render({ other: true }, {});
    expect(gl.real).toHaveBeenCalledTimes(1);
  });

  it('links a couple of programs a step, and reads each result back', async () => {
    const { gl, crew } = rig(['a', 'a', 'b', 'c', 'd', 'a', 'e'].map(mesh));
    const seen = [];
    while (gl.info.programs.length < 5) {
      await crew.step();
      seen.push(gl.info.programs.length);
    }
    expect(seen).toEqual([LINK_BATCH, LINK_BATCH * 2, 5]);
    expect(gl.real).not.toHaveBeenCalled();
    for (const p of gl.info.programs) expect(p.getUniforms).toHaveBeenCalledTimes(1);
  });

  it('then draws the scene in slices, every mesh once', async () => {
    const nodes = Array.from({ length: DRAW_BATCH * 2 + 5 }, () => mesh('a'));
    const { gl, crew } = rig(nodes);
    const slices = [];
    gl.real.mockImplementation(() => slices.push(nodes.filter((n) => n.layers.mask !== 0).length));
    while (await crew.step());
    expect(slices).toEqual([DRAW_BATCH, DRAW_BATCH, 5]);
    expect(crew.share()).toBe(1);
  });

  it('draws the shadow maps in the first slice and in the last full draw only', async () => {
    const { gl, crew } = rig(Array.from({ length: DRAW_BATCH * 3 }, () => mesh('a')));
    gl.shadowMap = { autoUpdate: true };
    const passes = [];
    gl.real.mockImplementation(() => passes.push(gl.shadowMap.autoUpdate));
    while (await crew.step());
    await crew.finish();
    expect(passes).toEqual([true, false, false, true]);
    expect(gl.shadowMap.autoUpdate).toBe(true);
  });

  it('takes up a mesh that was mounted, or given a new material, after it was done', async () => {
    const { scene, crew } = rig([mesh('a')]);
    while (await crew.step());
    scene.nodes.push(mesh('b'));
    expect(await crew.step()).toBe(true);
    while (await crew.step());
    scene.nodes[0].material = { kind: 'c' };
    expect(await crew.step()).toBe(true);
    expect(await crew.step()).toBe(false);
  });

  it('gets past a material that will not compile', async () => {
    const { gl, crew } = rig([mesh('broken'), mesh('a')]);
    let steps = 0;
    while (await crew.step() && steps < 20) steps += 1;
    expect(steps).toBeLessThan(20);
    expect(gl.info.programs.map((p) => p.kind)).toEqual(['a']);
  });
});
