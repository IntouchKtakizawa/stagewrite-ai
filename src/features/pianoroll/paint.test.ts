import { expect, test } from 'vitest';
import { contrast, rgb, shades } from './paint';

test('the name on a note is readable at every loudness, on every track, in both themes', async () => {
  // Read from disk, because vitest replaces imported style sheets with nothing. The name is a variable so that
  // Node's types stay out of the app.
  const module: string = 'node:fs';
  const fs = await import(/* @vite-ignore */ module) as { readFileSync: (path: string, encoding: string) => string };
  const css = fs.readFileSync('src/styles/tokens.css', 'utf8');
  // The light theme comes first in the file, then the dark one.
  const both = (name: string) => [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6})`, 'g'))].map((m) => m[1]);
  for (const theme of [0, 1]) {
    const t = { paper: both('paper')[theme], text: both('text')[theme] };
    for (let track = 0; track < 8; track++) {
      for (const { fill, ink } of shades(both(`track-${track}`)[theme], t)) {
        expect(contrast(fill.match(/\d+/g)!.map(Number), rgb(ink)), `theme ${theme} track ${track}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(rgb(both('accent')[theme]), rgb(both('accent-ink')[theme]))).toBeGreaterThanOrEqual(4.5);
  }
});
