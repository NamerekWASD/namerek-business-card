import { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { canvasCrew } from './canvasCrew.js';

// The job the old barrier never had: waiting for the renderer to compile.
//
// A `MeshStandardMaterial` becomes a GPU program the first time something tries
// to draw it, and this scene has a few dozen distinct ones across two contexts.
// Left to itself the renderer does that work spread over the first several
// frames — which is precisely the "every texture loads separately" the boot
// screen exists to stop. So each canvas hands the boot a crew that does it in
// pieces, at the stops of the needle; `stops.js` says when, `canvasCrew.js`
// what.
//
// One of these goes in each canvas, last, so its effect runs after the scene
// graph its siblings build has been committed — and a layout effect, because
// the crew also stops the canvas from drawing, and the first frame the render
// loop draws on its own links every program at once.

/**
 * @param {{
 *   name: string,
 *   join: (name: string, crew: import('./stops.js').Crew) => () => void,
 * }} props
 */
export default function CanvasBoot({ name, join }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const crew = canvasCrew({ gl, scene, camera, invalidate });
    const leave = join(name, crew);
    return () => { leave(); crew.release(); };
  }, [gl, scene, camera, invalidate, name, join]);

  return null;
}
