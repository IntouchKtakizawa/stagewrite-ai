import { expect, it } from 'vitest';
import type { Channel } from '../band/channels';
import { newClip } from '../../state/daw';
import { newProject, newTrack } from '../../state/project';
import { dropPast, owners, withTakeRows } from './rows';

const row = (id: string, kind: Channel['kind'] = 'audio') => ({ id, name: id, kind }) as Channel;
const p = { ...newProject(), tracks: ['v', 'w'].map((id) => ({ ...newTrack('piano', id), id, kind: 'audio' as const })), clips: [['a', 'g', true], ['b', 'g', false], ['c', 'h', true], ['d', 'h', true], ['e', 'h', false], ['f', null, false]].map(([id, takes, mute], i) => newClip({ id: id as string, trackId: 'v', name: 'x', asset: 'x', start: i * 9000, length: 1, takes: takes as string | null, mute: mute as boolean })) };

it('puts a row for each take under a track whose takes are shown', () => {
  const rows = withTakeRows(p, [row('v'), row('w')], new Set(['v', 'w', 'gone']));
  expect(rows.map((c) => c.id)).toEqual(['v', 'take:v:1', 'take:v:2', 'take:v:3', 'w']);
  expect(owners(rows).map((c) => c.id)).toEqual(['v', 'v', 'v', 'v', 'w']);
});
it('drops a track around the takes of another, never among them', () => {
  const rows = withTakeRows(p, [row('v'), row('w')], new Set(['v']));
  expect(dropPast(rows, 0.2)).toMatchObject({ line: 0, before: 'v' });
  for (const y of [0.8, 1.1, 2.5, 3.9]) expect(dropPast(rows, y)).toMatchObject({ line: 4, before: 'w' });
  expect(dropPast(rows, 4.8)).toMatchObject({ line: 5, before: null });
  expect(dropPast(rows, 9)).toMatchObject({ line: 5, before: null });
});
