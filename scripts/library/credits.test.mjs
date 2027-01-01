import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('names the maker of every recording where the app shows its licences', () => {
  expect(execFileSync('node', ['scripts/library/credits.mjs', '--check'], { encoding: 'utf8' })).toMatch(/nothing to change/);
});
