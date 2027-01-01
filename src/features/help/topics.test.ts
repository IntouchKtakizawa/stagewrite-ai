import { describe, expect, it } from 'vitest';
import guide from '../../../docs/studio-5/USER-GUIDE.md?raw';
import shortcuts from '../../../docs/studio-5/SHORTCUTS.md?raw';
import { CATALOGUE } from './catalogue';
import { guideSteps, toMarkdown } from './sheet';
import { TOPICS } from './topics';

const find = (id: string) => CATALOGUE.find((r) => r[1] === id);
describe('help', () => {
  it('has eleven topics of a few short steps each', () => {
    expect(new Set(TOPICS.map((t) => t.id)).size).toBe(11);
    for (const t of TOPICS) {
      expect(t.steps.length, t.id).toBeLessThanOrEqual(4);
      for (const s of t.steps) expect(s.text.length, s.text).toBeLessThan(150);
    }
  });
  it('leads only to commands that exist, and names only keys that exist', () => {
    for (const s of TOPICS.flatMap((t) => t.steps)) {
      if (s.go) expect(find(s.go), s.go).toBeTruthy();
      for (const [, id] of s.text.matchAll(/\{([\w.]+)\}/g)) expect(find(id)?.[4].length, id).toBeGreaterThan(0);
    }
  });
});
it('the written guides say what the app says', () => {
  expect(shortcuts).toBe(toMarkdown(CATALOGUE));
  expect(guide).toContain(guideSteps(CATALOGUE, TOPICS));
});
