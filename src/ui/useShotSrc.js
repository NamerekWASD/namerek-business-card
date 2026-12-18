import { useState } from 'react';

/**
 * The address a shot's `<img>` shows: its own, and the copy kept on this site
 * once that one has failed to load. `gallery.js` makes the same swap for the
 * canvas in the scene.
 *
 * @param {{ src: string, fallback?: string | null } | undefined} shot
 */
export default function useShotSrc(shot) {
  const [failed, setFailed] = useState(/** @type {string | null} */ (null));
  const src = shot?.fallback && failed === shot.src ? shot.fallback : shot?.src;
  return { src, onError: () => setFailed(shot?.src ?? null) };
}
