import { afterEach, describe, expect, it, vi } from 'vitest';
import { keyboardHeight } from './keyboard';
import { sameBuild } from './updates';

describe('the on-screen keyboard', () => {
  it('is the part of the window the page cannot be seen in', () => { expect(keyboardHeight(844, 508.4, 1)).toBe(336); });
  it('is not mistaken for a zoomed page or a browser bar', () => {
    expect(keyboardHeight(844, 422, 2)).toBe(0);
    expect(keyboardHeight(844, 760, 1)).toBe(0);
  });
});

it('a waiting version is the same build only if it holds the script this page runs', () => {
  expect(sameBuild('assets/index-A.js', ['./', 'assets/index-A.js'])).toBe(true);
  expect(sameBuild('assets/index-A.js', ['./', 'assets/index-B.js'])).toBe(false);
});

describe('layout', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  // Just enough of matchMedia for lists of max-width, min-width and max-height.
  const at = async (w: number, h: number) => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.split(',').some((part) => [...part.matchAll(/\((min|max)-(width|height): (\d+)px\)/g)].every(([, end, side, px]) => (end === 'max' ? (side === 'width' ? w : h) <= +px : (side === 'width' ? w : h) >= +px))),
      addEventListener() {}, removeEventListener() {},
    }));
    vi.resetModules();
    return (await import('./layout')).getLayout();
  };
  it.each([[390, 844, 'phone'], [844, 390, 'phone'], [932, 430, 'phone'], [768, 1024, 'tablet'], [1024, 768, 'tablet'], [1099, 800, 'tablet'], [1180, 820, 'desk'], [1440, 900, 'desk']])('%i by %i is a %s', async (w, h, want) => { expect(await at(w, h)).toBe(want); });
});
