import { expect, it } from 'vitest';
import { onCourse } from './glide';

it('leaves the playhead alone while it is on its way, and corrects it after a jump, a new tempo, a zoom, a stop, or in good time before it runs out', () => {
  const run = { x: 100, speed: 0.1, at: 1000 };
  expect(onCourse(run, 150, 0.1, 1500)).toBe(true);
  expect(onCourse(run, 151, 0.1, 1500)).toBe(true);
  expect(onCourse(run, 20, 0.1, 1500)).toBe(false);
  expect(onCourse(run, 150, 0.11, 1500)).toBe(false);
  expect(onCourse(run, 150, 0, 1500)).toBe(false);
  expect(onCourse(run, 260, 0.1, 2600)).toBe(false);
  expect(onCourse(null, 100, 0.1, 1000)).toBe(false);
});
it('allows for a clock that moves in steps, however far the song is zoomed in', () => {
  expect(onCourse({ x: 0, speed: 1, at: 0 }, 520, 1, 500)).toBe(true);
  expect(onCourse({ x: 0, speed: 1, at: 0 }, 540, 1, 500)).toBe(false);
});
