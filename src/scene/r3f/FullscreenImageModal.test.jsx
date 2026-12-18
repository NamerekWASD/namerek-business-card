// @vitest-environment jsdom
//
// NBC-116. The hands and the keys of the viewer; its geometry is in
// `pictureZoom.test.js`. jsdom lays nothing out, so the stage and the file are
// given sizes: 1000×600 of room, a picture that fits it at 800×600.

import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import FullscreenImageModal from './FullscreenImageModal.jsx';
import { SLIDES } from '../../decks/projects.js';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Element.prototype.setPointerCapture = () => {};
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 1000, height: 600,
  });
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(3200);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(2400);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete Element.prototype.setPointerCapture;
});

const open = (page = 0) => {
  const calls = { onClose: vi.fn(), onPrev: vi.fn(), onNext: vi.fn() };
  const at = (p) => <FullscreenImageModal open page={p} {...calls} />;
  const view = render(at(page));
  const stage = view.container.querySelector('.fullscreen-modal-stage');
  return {
    ...calls,
    stage,
    image: () => view.container.querySelector('img'),
    transform: () => view.container.querySelector('img').style.transform,
    show: (p) => view.rerender(at(p)),
    container: view.container,
  };
};

// jsdom has no PointerEvent with these fields everywhere, so they are put on.
const pointer = (node, type, { x, y, id = 1, kind = 'mouse' }) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerId: { value: id }, pointerType: { value: kind } });
  fireEvent(node, event);
};

/** A press that may travel; the click after it lands on the stage, as a captured pointer's does. */
const press = (stage, target, from, to = from, kind = 'mouse') => {
  pointer(target, 'pointerdown', { ...from, kind });
  if (to !== from) pointer(stage, 'pointermove', { ...to, kind });
  pointer(stage, 'pointerup', { ...to, kind });
  fireEvent.click(stage, { clientX: to.x, clientY: to.y });
};

const middle = { x: 500, y: 300 };
const key = (name) => fireEvent.keyDown(document.activeElement, { key: name });

describe('zoom', () => {
  it('a double click zooms into the place and the next one gives the whole back', () => {
    const { stage, image, transform, onClose } = open();
    press(stage, image(), middle);
    expect(transform(), 'one click already zoomed').toBe('');
    press(stage, image(), middle);
    expect(transform()).toContain('scale(4)');
    press(stage, image(), middle);
    press(stage, image(), middle);
    expect(transform()).toBe('');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a double tap does the same', () => {
    const { stage, image, transform } = open();
    press(stage, image(), middle, middle, 'touch');
    press(stage, image(), middle, middle, 'touch');
    expect(transform()).toContain('scale(4)');
  });

  it('the wheel zooms and the page under the viewer does not hear it', () => {
    const { image, transform } = open();
    const heard = fireEvent.wheel(image(), { deltaY: -100, clientX: 500, clientY: 300 });
    expect(heard, 'the default was left to the page').toBe(false);
    expect(transform()).toContain('scale(1.2');
  });

  it('two fingers spread zoom, and are no swipe after', () => {
    const { stage, image, transform, onNext, onPrev } = open(1);
    pointer(image(), 'pointerdown', { x: 450, y: 300, id: 1, kind: 'touch' });
    pointer(image(), 'pointerdown', { x: 550, y: 300, id: 2, kind: 'touch' });
    pointer(stage, 'pointermove', { x: 650, y: 300, id: 2, kind: 'touch' });
    expect(transform()).toContain('scale(2)');
    pointer(stage, 'pointerup', { x: 650, y: 300, id: 2, kind: 'touch' });
    pointer(stage, 'pointerup', { x: 450, y: 300, id: 1, kind: 'touch' });
    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).not.toHaveBeenCalled();
  });

  it('the keys zoom, and 0 resets', () => {
    const { transform } = open();
    key('+');
    expect(transform()).toContain('scale(1.5)');
    key('-');
    expect(transform()).toBe('');
    key('=');
    key('0');
    expect(transform()).toBe('');
  });

  it('another shot is shown whole', () => {
    const { transform, show } = open();
    key('+');
    show(1);
    expect(transform()).toBe('');
    key('+');
    expect(transform()).toContain('scale(1.5)');
  });
});

describe('moving and turning', () => {
  it('a drag moves a zoomed picture and neither turns nor closes', () => {
    const { stage, image, transform, onNext, onClose } = open();
    key('+');
    key('+');
    const before = transform();
    press(stage, image(), middle, { x: 420, y: 280 });
    expect(transform()).not.toBe(before);
    expect(onNext).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a swipe over a whole picture turns it', () => {
    const { stage, image, onPrev, onNext } = open(1);
    press(stage, image(), middle, { x: 400, y: 310 }, 'touch');
    expect(onNext).toHaveBeenCalledTimes(1);
    press(stage, image(), middle, { x: 600, y: 310 }, 'touch');
    expect(onPrev).toHaveBeenCalledTimes(1);
  });

  it('a mostly vertical stroke turns nothing', () => {
    const { stage, image, onPrev, onNext } = open(1);
    press(stage, image(), middle, { x: 430, y: 200 }, 'touch');
    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).not.toHaveBeenCalled();
  });

  it('the arrows turn a whole picture and move a zoomed one', () => {
    const { transform, onNext } = open();
    key('ArrowRight');
    expect(onNext).toHaveBeenCalledTimes(1);
    key('+');
    key('+');
    const before = transform();
    key('ArrowRight');
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(transform()).not.toBe(before);
  });
});

describe('closing', () => {
  it('Escape closes, zoomed or not', () => {
    const { onClose } = open();
    key('+');
    key('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a press beside the picture closes, a drag that began there does not', () => {
    const { stage, onClose } = open();
    press(stage, stage, { x: 20, y: 20 }, { x: 40, y: 80 });
    expect(onClose).not.toHaveBeenCalled();
    press(stage, stage, { x: 20, y: 20 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('beside a zoomed picture the first press shows it whole, and its second tap does not close', () => {
    const { stage, transform, onClose } = open();
    key('+');
    press(stage, stage, { x: 20, y: 20 }, undefined, 'touch');
    expect(transform()).toBe('');
    press(stage, stage, { x: 20, y: 20 }, undefined, 'touch');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('the second click of the double one that opened the viewer does not close it', () => {
    const { stage, onClose } = open();
    pointer(stage, 'pointerdown', { x: 20, y: 20 });
    pointer(stage, 'pointerup', { x: 20, y: 20 });
    fireEvent.click(stage, { detail: 2 });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('focus and the original', () => {
  it('turning a shot leaves the focus on the button that turned it', () => {
    const { container, show } = open(1);
    const next = container.querySelector('.fullscreen-modal-nav--next');
    next.focus();
    show(2);
    expect(document.activeElement).toBe(container.querySelector('.fullscreen-modal-nav--next'));
  });

  it('keeps the focus inside when that button is gone', () => {
    const { container, show } = open(1);
    container.querySelector('.fullscreen-modal-nav--prev').focus();
    show(0);
    expect(document.activeElement).toBe(container.querySelector('.fullscreen-modal-close'));
  });

  it('links the file itself, in a tab of its own', () => {
    const { container } = open();
    const link = container.querySelector('a.fullscreen-modal-original');
    expect(link.getAttribute('href')).toBe(SLIDES[0].src);
    expect(link.target).toBe('_blank');
    expect(link.getAttribute('aria-label')).toBeTruthy();
  });

  it('shows and links the own copy when the remote picture does not come', () => {
    const { container, image, show } = open();
    expect(SLIDES[0].fallback).toBeTruthy();
    fireEvent.error(image());
    expect(image().getAttribute('src')).toBe(SLIDES[0].fallback);
    expect(container.querySelector('a.fullscreen-modal-original').getAttribute('href')).toBe(SLIDES[0].fallback);
    show(1);
    expect(image().getAttribute('src')).toBe(SLIDES[1].src);
  });
});
