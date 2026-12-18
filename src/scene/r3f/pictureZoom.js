// The geometry of the fullscreen viewer's zoom, ported from Even Keel's picture
// viewer. No DOM here: the hands and the keys are in `usePictureZoom.js`.

/**
 * @typedef {{ width: number, height: number }} Size
 * @typedef {{ x: number, y: number }} Point
 *
 * The room a picture has: the whole `area` for a zoomed one, the area less
 * `inset` for one shown whole. `source` is the file's own size.
 * @typedef {{
 *   area: Size,
 *   inset: { top: number, right: number, bottom: number, left: number },
 *   source: Size,
 * }} Frame
 *
 * The picture's scale against its whole size, and its top left corner in the
 * stage.
 * @typedef {{ scale: number, left: number, top: number }} View
 */

// The least limit of the zoom, for a file hardly larger than it is shown.
const LEAST_LIMIT = 2.5;
const LEAST_STEP = 2;

/**
 * The size the picture takes whole: never over its own, as the stylesheet's
 * `max-width` and `max-height` give it.
 * @param {Frame} frame @returns {Size}
 */
function wholeSize({ area, inset, source }) {
  const width = area.width - inset.left - inset.right;
  const height = area.height - inset.top - inset.bottom;
  const by = Math.min(1, width / source.width, height / source.height);
  return { width: source.width * by, height: source.height * by };
}

/**
 * One side's place. A side inside the insets is centred between them; past
 * them it takes their room evenly, so nothing jumps as the zoom starts; one
 * longer than the stage keeps it covered.
 */
function settle(at, room, before, after, length) {
  const inner = room - before - after;
  if (length <= inner) return before + (inner - length) / 2;
  if (length < room) return (before * (room - length)) / (before + after);
  return Math.min(0, Math.max(room - length, at));
}

/** @returns {View} */
function placed(scale, left, top, frame) {
  const { area, inset } = frame;
  const whole = wholeSize(frame);
  return {
    scale,
    left: settle(left, area.width, inset.left, inset.right, whole.width * scale),
    top: settle(top, area.height, inset.top, inset.bottom, whole.height * scale),
  };
}

/** The picture whole. @param {Frame} frame @returns {View} */
export const fitted = (frame) => placed(1, 0, 0, frame);

/**
 * How far one press zooms and where the zoom ends. A press shows a pixel of
 * the file by a pixel of the screen, `density` of them in a CSS one.
 * @param {Frame} frame @param {number} density
 * @returns {{ step: number, most: number }}
 */
export function limits(frame, density) {
  const own = frame.source.width / wholeSize(frame).width;
  const most = Math.max(own, LEAST_LIMIT);
  return { step: Math.min(Math.max(own / density, LEAST_STEP), most), most };
}

/**
 * Scales the picture around a point of the stage, which keeps what is under it.
 * @param {View} view @param {number} scale @param {Point} point @param {Frame} frame
 * @returns {View}
 */
export function zoomTo(view, scale, point, frame) {
  const to = Math.min(Math.max(scale, 1), limits(frame, 1).most);
  const by = to / view.scale;
  return placed(to, point.x - (point.x - view.left) * by, point.y - (point.y - view.top) * by, frame);
}

/** @param {View} view @param {number} dx @param {number} dy @param {Frame} frame @returns {View} */
export const panBy = (view, dx, dy, frame) => placed(view.scale, view.left + dx, view.top + dy, frame);

/**
 * The view as the picture's `transform` with its origin at the top left corner.
 * @param {View} view @param {Frame} frame @returns {string}
 */
export function transformOf(view, frame) {
  const whole = fitted(frame);
  return `translate(${view.left - whole.left}px, ${view.top - whole.top}px) scale(${view.scale})`;
}
