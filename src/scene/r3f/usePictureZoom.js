import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import {
  fitted, limits, panBy, transformOf, zoomTo,
} from './pictureZoom.js';

const SWIPE = 60;
// How far a press may stray before it is a drag: a finger rolls, a mouse does not.
const STRAY = { touch: 10, mouse: 4 };
// A mouse gets the half second operating systems give a double click.
const DOUBLE_MS = { touch: 320, mouse: 500 };
const DOUBLE_PX = 40;
const KEY_ZOOM = 1.5;
const KEY_PAN = 120;
// A wheel's line in pixels, for Firefox with a mouse.
const WHEEL_LINE = 33;

const ZOOM_KEYS = { '+': KEY_ZOOM, '=': KEY_ZOOM, '-': 1 / KEY_ZOOM };
const PAN_KEYS = {
  ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
};

const spread = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The viewer's hands and keys, ported from Even Keel's picture viewer: a double
 * click or a double tap zooms into a place and back, the wheel and a pinch zoom
 * around the pointer, a drag moves the zoomed picture, a swipe over a whole one
 * turns it. Whoever shows another picture calls `reset`.
 *
 * `dialog` and `stage` have to be mounted for as long as the hook is.
 *
 * @param {import('react').RefObject<HTMLElement>} dialog
 * @param {import('react').RefObject<HTMLElement>} stage holds the `<img>`; its padding is the room a whole picture leaves
 * @param {{ onTurn: (step: 1 | -1) => void, onClose: () => void }} options
 */
export default function usePictureZoom(dialog, stage, { onTurn, onClose }) {
  const view = useRef(null);
  const [shown, setShown] = useState({ transform: undefined, glide: false });

  const fingers = useRef(new Map());
  const press = useRef(null);
  // What the press has become: anything but a click leaves the click after it unheard.
  const dragged = useRef(false);
  const pinched = useRef(false);
  const tap = useRef(null);
  const restored = useRef(-Infinity);

  // Null until the picture has loaded, and for a broken one.
  const frame = useCallback(() => {
    const box = stage.current;
    const image = box?.querySelector('img');
    if (!image?.naturalWidth || !image.naturalHeight) return null;
    const css = getComputedStyle(box);
    const side = (value) => parseFloat(value) || 0;
    // Not `clientHeight`: it is rounded, and the zoom multiplies the lost half of a pixel.
    const { width, height } = box.getBoundingClientRect();
    return {
      area: { width, height },
      inset: {
        top: side(css.paddingTop), right: side(css.paddingRight), bottom: side(css.paddingBottom), left: side(css.paddingLeft),
      },
      source: { width: image.naturalWidth, height: image.naturalHeight },
    };
  }, [stage]);

  const put = useCallback((next, at, glide) => {
    view.current = next && next.scale > 1.001 ? next : null;
    setShown({ transform: view.current ? transformOf(view.current, at) : undefined, glide });
  }, []);

  const reset = useCallback((glide = false) => {
    tap.current = null;
    put(null, null, glide);
  }, [put]);

  const zoom = useCallback((by, point, glide = false) => {
    const at = frame();
    if (!at) return;
    const from = view.current ?? fitted(at);
    put(zoomTo(from, from.scale * by, point ?? { x: at.area.width / 2, y: at.area.height / 2 }, at), at, glide);
  }, [frame, put]);

  const pan = useCallback((dx, dy, glide = false) => {
    const at = frame();
    if (at && view.current) put(panBy(view.current, dx, dy, at), at, glide);
  }, [frame, put]);

  const toggle = (point) => {
    const at = frame();
    if (view.current) reset(true);
    else if (at) zoom(limits(at, window.devicePixelRatio || 1).step, point, true);
  };

  const inStage = useCallback((event) => {
    const box = stage.current.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }, [stage]);

  // Puts a zoomed picture back inside its edges when the window changes under it.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const at = frame();
      if (at && view.current) put(zoomTo(view.current, view.current.scale, { x: 0, y: 0 }, at), at, false);
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [stage, frame, put]);

  // Not React's `onWheel`, which is passive: the page under the viewer would
  // scroll, and a touchpad's pinch would zoom it.
  useEffect(() => {
    const box = dialog.current;
    const wheel = (event) => {
      event.preventDefault();
      if (!stage.current?.contains(event.target)) return;
      const pixels = event.deltaY * (event.deltaMode === 1 ? WHEEL_LINE : 1);
      // A touchpad's pinch comes as a wheel with Ctrl, in much smaller steps.
      zoom(Math.exp(-Math.min(Math.max(pixels, -120), 120) * (event.ctrlKey ? 0.01 : 0.002)), inStage(event));
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, [dialog, stage, zoom, inStage]);

  const pinch = () => {
    const [a, b] = [...fingers.current.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: spread(a, b) };
  };

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    if (fingers.current.size === 0) {
      press.current = {
        x: event.clientX,
        y: event.clientY,
        kind: event.pointerType === 'touch' ? 'touch' : 'mouse',
        // It began beside the picture, not on it.
        empty: event.target === event.currentTarget,
      };
      dragged.current = false;
      pinched.current = false;
    } else pinched.current = true;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event) => {
    const last = fingers.current.get(event.pointerId);
    const start = press.current;
    if (!last || !start) return;
    const here = { x: event.clientX, y: event.clientY };
    if (fingers.current.size > 1) {
      const before = pinch();
      fingers.current.set(event.pointerId, here);
      if (fingers.current.size > 2) return;
      const after = pinch();
      zoom(after.span / Math.max(before.span, 1), inStage({ clientX: before.x, clientY: before.y }));
      pan(after.x - before.x, after.y - before.y);
      return;
    }
    if (!dragged.current && !pinched.current && spread(here, start) < STRAY[start.kind]) return;
    // The way to the threshold is not lost: the first move covers it.
    fingers.current.set(event.pointerId, here);
    dragged.current = true;
    pan(here.x - last.x, here.y - last.y);
  };

  const onPointerEnd = (event) => {
    const start = press.current;
    if (!fingers.current.delete(event.pointerId) || fingers.current.size > 0 || !start) return;
    if (event.type !== 'pointerup' || pinched.current) return;
    if (dragged.current) {
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!view.current && Math.abs(dx) >= SWIPE && Math.abs(dx) > 1.5 * Math.abs(dy)) onTurn(dx < 0 ? 1 : -1);
      return;
    }
    if (start.empty) return;
    // Counted here and not by clicks: a browser drops the click of a tap that
    // stops a fling, and the first click of a pair may have opened the viewer.
    const at = { ...inStage(event), time: event.timeStamp };
    const again = tap.current && at.time - tap.current.time < DOUBLE_MS[start.kind] && spread(at, tap.current) < DOUBLE_PX;
    tap.current = again ? null : at;
    if (again) toggle(at);
  };

  // A captured pointer's click lands on the stage whatever was pressed, so the
  // press says what it was.
  const onClick = (event) => {
    const start = press.current;
    if (!start?.empty || dragged.current || pinched.current) return;
    if (view.current) {
      reset(true);
      restored.current = event.timeStamp;
    } else if (event.detail < 2 && event.timeStamp - restored.current > DOUBLE_MS[start.kind]) onClose();
  };

  /** True for a key the zoom took; the arrows are its own only over a zoomed picture. */
  const onKeyDown = useCallback((event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    const by = ZOOM_KEYS[event.key];
    const move = PAN_KEYS[event.key];
    if (by) zoom(by, undefined, true);
    else if (event.key === '0') reset(true);
    else if (move && view.current) pan(move[0] * KEY_PAN, move[1] * KEY_PAN, true);
    else return false;
    event.preventDefault();
    return true;
  }, [zoom, reset, pan]);

  return {
    zoomed: shown.transform !== undefined,
    transform: shown.transform,
    glide: shown.glide,
    reset,
    onKeyDown,
    /** For the stage. */
    hands: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onClick,
      // Keeps the focus in the viewer and starts no selection.
      onMouseDown: (event) => event.preventDefault(),
    },
  };
}
