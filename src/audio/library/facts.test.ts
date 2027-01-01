import { expect, test } from 'vitest';
import { missingWords } from './facts';

test('what did not arrive is told apart from what arrived in part', () => {
  const none = (...ids: string[]) => (id: string) => ids.includes(id);
  expect(missingWords(['flute'])).toBe('Recordings of Flute could not be loaded, so some of its notes are silent.');
  expect(missingWords(['flute'], none('flute'))).toBe('None of the recordings of Flute could be loaded, so it is silent.');
  expect(missingWords(['flute', 'oboe'], none('flute', 'oboe'))).toBe('None of the recordings of Flute and Oboe could be loaded, so they are silent.');
  expect(missingWords(['flute', 'oboe'], none('oboe'))).toBe('None of the recordings of Oboe could be loaded, so it is silent. Some recordings of Flute could not be loaded, so some of its notes are silent.');
});
