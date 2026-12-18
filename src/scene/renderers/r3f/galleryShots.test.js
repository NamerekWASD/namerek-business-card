import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const REMOTE = 'https://example.com/a.png';
const COPY = '/a.png';

/** @type {Array<{ src: string, crossOrigin: string | null, fire: (type: string) => void }>} */
let asked;
let loadShot;
let readyShot;

beforeEach(async () => {
  asked = [];
  vi.stubGlobal('Image', class extends EventTarget {
    crossOrigin = null;

    set src(url) {
      asked.push({ src: url, crossOrigin: this.crossOrigin, fire: (type) => this.dispatchEvent(new Event(type)) });
    }
  });
  vi.resetModules();
  ({ loadShot, readyShot } = await import('./gallery.js'));
});

afterEach(() => vi.unstubAllGlobals());

describe('fetching a shot for the glass', () => {
  it('asks for it with CORS, or a picture from another host could not be uploaded as a texture', () => {
    loadShot({ src: REMOTE });
    expect(asked[0]).toMatchObject({ src: REMOTE, crossOrigin: 'anonymous' });
  });

  it('goes to the network once for one picture', async () => {
    const shot = { src: REMOTE, fallback: COPY };
    const first = loadShot(shot);
    const second = loadShot(shot);
    asked[0].fire('load');
    expect(await first).toBe(await second);
    expect(asked).toHaveLength(1);
    expect(readyShot(REMOTE)).toBe(await first);
  });

  it('shows the own copy when the remote picture does not come', async () => {
    const shot = loadShot({ src: REMOTE, fallback: COPY });
    asked[0].fire('error');
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1].src).toBe(COPY);
    asked[1].fire('load');
    const picture = await shot;
    expect(readyShot(REMOTE)).toBe(picture);
  });

  it('fails when neither comes, and asks again on the next visit', async () => {
    const shot = loadShot({ src: REMOTE, fallback: COPY });
    asked[0].fire('error');
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    asked[1].fire('error');
    await expect(shot).rejects.toThrow();
    expect(readyShot(REMOTE)).toBeNull();
    loadShot({ src: REMOTE, fallback: COPY });
    expect(asked).toHaveLength(3);
  });
});
