import { useEffect } from 'react';
import { DECKS } from '../lift/decks.js';

/** How long a visitor has to stay for the floor to count, so that a scroll
 *  from the ground to the last floor does not count the ones it passes. */
const DWELL = 1000;

const urlOf = (floor) => (floor === 0 ? '/' : `/#${DECKS[floor].id}`);

// The floor last counted, for the whole page and not for one component: the
// flat card takes over from a failed scene in the middle of a visit. It starts
// on the ground floor because the tracker counts the arrival itself.
let counted = 0;

/** Runs once the page has loaded. By then the tracker, an async script, has
 *  either run and counted the arrival or is not coming at all. */
function whenLoaded(run) {
  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
}

/**
 * Counts every floor the visitor stops at as a page of its own in Umami
 * (`/#leistungen`, `/#projekte`…), in either view. Does nothing where the
 * tracker is blocked or not set up.
 *
 * @param {number} floor index into `DECKS`
 */
export default function useFloorViews(floor) {
  useEffect(() => {
    if (floor === counted) return undefined;
    const timer = setTimeout(() => {
      const referrer = urlOf(counted);
      counted = floor;
      whenLoaded(() => window.umami?.track((props) => ({ ...props, url: urlOf(floor), referrer })));
    }, DWELL);
    return () => clearTimeout(timer);
  }, [floor]);
}
