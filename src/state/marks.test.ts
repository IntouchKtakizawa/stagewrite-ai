import { expect, it } from 'vitest';
import { tempoOf } from '../music/tempo';
import { moveMark, placeMarker, placeTempo, removeMark, renameMark } from './marks';
import { newProject } from './project';
import { parseProject } from './schema';

it('names markers, keeps them in order, and never two at one place', () => {
  let p = placeMarker(placeMarker(newProject(), 3840), 0);
  expect(p.markers.map((m) => [m.name, m.tick])).toEqual([['Marker 2', 0], ['Marker 1', 3840]]);
  p = renameMark(p, p.markers[1].id, 'Drop');
  p = moveMark(p, p.markers[1].id, 0);
  expect(p.markers.map((m) => m.name)).toEqual(['Drop']);
  expect(removeMark(p, p.markers[0].id).markers).toEqual([]);
});

it('changes tempo from a place on, and at the start changes the song', () => {
  const p = placeTempo({ ...newProject(), bpm: 120 }, 1920, 60), id = p.tempo[0].id;
  expect(tempoOf(p).seconds(3840)).toBeCloseTo(2 + 4);
  expect(placeTempo(p, 0, 90)).toMatchObject({ bpm: 90, tempo: [{ bpm: 60 }] });
  expect(placeTempo(p, 1920, 999, id).tempo).toEqual([{ id, tick: 1920, bpm: 240 }]);
  expect(moveMark(p, id, -50).tempo[0].tick).toBe(1);
  expect(parseProject(JSON.parse(JSON.stringify(p)))!.tempo).toEqual(p.tempo);
});
