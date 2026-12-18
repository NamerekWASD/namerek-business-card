import { useEffect, useLayoutEffect, useRef } from 'react';
import { LAYERS } from '../layers.js';
import { SLIDES, localized } from '../../decks/projects.js';
import { useLocale, useT } from '../../i18n/LocaleContext.jsx';
import { ExternalIcon } from '../../ui/icons.jsx';
import useShotSrc from '../../ui/useShotSrc.js';
import usePictureZoom from './usePictureZoom.js';

const FOCUSABLE_SELECTOR = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Mounted from `Dieselpunk` as a DOM sibling of the scene's `<Canvas>`, never
// as its descendant — see `fullscreenImage.js` for why that boundary matters.
//
// `page` is the same flat counter the console on the wall pages — not a copy
// of it — so PREV/NEXT here move the console too, and closing the modal
// leaves the glass showing whatever was looked at last.
//
// ── why the far side of a project gets a name, not a chevron ────────────────
// A run of pictures is usually one project, and inside one project PREV/NEXT
// is enough — pressing it is never a surprise. But `SLIDES` is flat across the
// whole archive (see `projects.js`), so pressing NEXT on the last shot of one
// project lands on the first shot of the next, and a bare chevron there reads
// as "one more of these" when it is actually "somewhere else entirely". The
// neighbour's own title on the button is what tells you before you press it.
export default function FullscreenImageModal({ open, page, ...actions }) {
  const slide = open ? SLIDES[page] : null;
  return slide ? <Viewer slide={slide} page={page} {...actions} /> : null;
}

// Mounted for exactly as long as the modal is open.
function Viewer({
  slide, page, onClose, onPrev, onNext,
}) {
  const { locale } = useLocale();
  const t = useT();
  const dialogRef = useRef(null);
  const stageRef = useRef(null);
  const closeButtonRef = useRef(null);
  const pressedRef = useRef(null);
  const zoom = usePictureZoom(dialogRef, stageRef, {
    onTurn: (step) => (step === 1 ? onNext : onPrev)(),
    onClose,
  });
  const { reset, onKeyDown: zoomKey } = zoom;
  const picture = useShotSrc(slide);

  // Focus moves in on open and comes back out on close — the trigger is a
  // click on a mesh inside the R3F canvas, not a focusable DOM element, so
  // whatever had focus before (usually `body`) is what "back" means here.
  useEffect(() => {
    const target = document.activeElement;
    closeButtonRef.current?.focus();
    return () => {
      if (target instanceof HTMLElement && document.contains(target)) target.focus();
    };
  }, []);

  // Before paint, so the next shot is never seen through the last one's zoom.
  useLayoutEffect(() => reset(), [page, reset]);

  // PREV and NEXT leave the tree at either end of the archive, and take the
  // focus with them if they had it.
  useEffect(() => {
    if (!dialogRef.current.contains(document.activeElement)) closeButtonRef.current?.focus();
  }, [page]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (zoomKey(e)) return;
      if (e.key === 'ArrowLeft') {
        onPrev();
        return;
      }
      if (e.key === 'ArrowRight') {
        onNext();
        return;
      }
      if (e.key !== 'Tab') return;
      // The trap: Tab and Shift+Tab both stay inside the dialog's own
      // focusable elements, wrapping at either end rather than escaping to
      // whatever the background left focusable — see NAM-19 for why the
      // background needs its own answer to that too.
      const focusable = Array.from(dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [zoomKey, onClose, onPrev, onNext]);

  const prevSlide = page > 0 ? SLIDES[page - 1] : null;
  const nextSlide = page < SLIDES.length - 1 ? SLIDES[page + 1] : null;
  const prevIsProject = !!prevSlide && prevSlide.project !== slide.project;
  const nextIsProject = !!nextSlide && nextSlide.project !== slide.project;
  const caption = localized(slide.caption, slide.captionI18n, locale);

  // `tabIndex` on the dialog is for Safari, which gives a pressed button no
  // focus and would drop it to the page.
  return (
    <div
      ref={dialogRef}
      className={`fullscreen-modal-overlay${zoom.zoomed ? ' is-zoomed' : ''}`}
      style={{ zIndex: LAYERS.fullscreenImage }}
      role="dialog"
      aria-modal="true"
      aria-label={t('fullscreenModal.ariaLabel')}
      tabIndex={-1}
    >
      <button
        ref={closeButtonRef}
        type="button"
        className="fullscreen-modal-close"
        onClick={onClose}
        aria-label={t('fullscreenModal.close')}
      >
        ×
      </button>
      <a
        className="fullscreen-modal-original"
        href={picture.src}
        target="_blank"
        rel="noreferrer"
        aria-label={t('fullscreenModal.original')}
        title={t('fullscreenModal.original')}
      >
        <ExternalIcon />
      </a>

      {prevSlide && (
        <button
          type="button"
          className={`fullscreen-modal-nav fullscreen-modal-nav--prev${prevIsProject ? ' fullscreen-modal-nav--project' : ''}`}
          onClick={onPrev}
          aria-label={prevIsProject ? t('fullscreenModal.prevProject', { title: prevSlide.title }) : t('fullscreenModal.prevPhoto')}
        >
          <span className="fullscreen-modal-nav-glyph">‹</span>
          {prevIsProject && <span className="fullscreen-modal-nav-label">{prevSlide.title}</span>}
        </button>
      )}

      {/* The figure's own ground is the strip either side of the caption; the
          stage answers for the rest. Both ends of the press are asked for, so
          selecting the caption and letting go beside it closes nothing. */}
      <figure
        className="fullscreen-modal-figure"
        onPointerDown={(e) => { pressedRef.current = e.target; }}
        onClick={(e) => {
          if (e.target !== e.currentTarget || pressedRef.current !== e.currentTarget) return;
          if (zoom.zoomed) reset(true);
          else onClose();
        }}
      >
        <div ref={stageRef} className="fullscreen-modal-stage" {...zoom.hands}>
          <img
            key={picture.src}
            src={picture.src}
            onError={picture.onError}
            alt={caption || slide.title}
            className={`fullscreen-modal-image${zoom.glide ? ' is-gliding' : ''}`}
            style={{ transform: zoom.transform }}
            draggable={false}
          />
        </div>
        <figcaption className="fullscreen-modal-caption">
          <span className="fullscreen-modal-title">{slide.title}</span>
          {caption && <span className="fullscreen-modal-caption-text">{caption}</span>}
          <span className="fullscreen-modal-counter">{slide.shot} / {slide.shots}</span>
        </figcaption>
      </figure>

      {nextSlide && (
        <button
          type="button"
          className={`fullscreen-modal-nav fullscreen-modal-nav--next${nextIsProject ? ' fullscreen-modal-nav--project' : ''}`}
          onClick={onNext}
          aria-label={nextIsProject ? t('fullscreenModal.nextProject', { title: nextSlide.title }) : t('fullscreenModal.nextPhoto')}
        >
          {nextIsProject && <span className="fullscreen-modal-nav-label">{nextSlide.title}</span>}
          <span className="fullscreen-modal-nav-glyph">›</span>
        </button>
      )}
    </div>
  );
}
