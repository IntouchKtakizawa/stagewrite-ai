import { describe, expect, it } from 'vitest';
import { effectOf, newInsert } from '../../audio/fx/registry';
import { addInserts, addBus, addSend, newBus, targetValue } from '../../state/mixer';
import { emptyProject, newTrack } from '../../state/project';
import { heightOf } from '../arrange/automation';
import { addressName, grips, moveTo, readLinks, withLink, type Link } from './learn';

const link = (channel: string, target: string, controller: number, input = 'Keys'): Link => ({ channel, target, input, midi: 0, controller });

describe('MIDI learn', () => {
  it('moves every kind of control over its whole way', () => {
    const base = { ...emptyProject(), tracks: [{ ...newTrack('piano', 'Keys'), id: 't' }] }, bus = newBus(base), insert = newInsert('eq8'), knob = effectOf('eq8')!.params.find((d) => !d.options && !d.id.startsWith('on'))!;
    const p = addSend(addBus(addInserts(base, 't', [insert]), bus), 't', bus.id), freq = `fx:${insert.id}:${knob.id}`;
    for (const [channel, target] of [['t', 'volume'], ['t', 'pan'], ['t', `send:${bus.id}`], ['master', 'volume'], [bus.id, 'volume'], ['t', freq]]) for (const at of [0, 0.35, 1]) {
      expect(heightOf(target, targetValue(moveTo(p, { channel, target }, at), channel, target)), `${channel} ${target}`).toBeCloseTo(at, 1);
    }
    expect(addressName(p, { channel: 't', target: 'volume' })).toBe('Keys: Volume');
  });
  it('takes hold only when the knob reaches where the control stands', () => {
    expect(grips(undefined, 0.1, 0.8)).toBe(false);
    expect(grips({ at: 0.1, left: null }, 0.5, 0.8)).toBe(false);
    expect(grips({ at: 0.5, left: null }, 0.9, 0.8)).toBe(true);
    expect(grips({ at: 0.9, left: 0.9 }, 0.3, 0.9)).toBe(true);
    // Moved with the mouse in between.
    expect(grips({ at: 0.3, left: 0.3 }, 0.32, 0.7)).toBe(false);
  });
  it('gives a knob one control in a song, and keeps what it does in others', () => {
    const here = (a: { channel: string }) => a.channel !== 'elsewhere', links = [link('a', 'volume', 20), link('elsewhere', 'volume', 20)];
    expect(withLink(links, link('b', 'pan', 20), here)).toEqual([link('elsewhere', 'volume', 20), link('b', 'pan', 20)]);
    expect(withLink(links, link('a', 'volume', 21), here)).toEqual([link('elsewhere', 'volume', 20), link('a', 'volume', 21)]);
  });
  it('reads back only what makes sense', () => {
    expect(readLinks(JSON.stringify([link('a', 'pan', 7), { channel: 'a' }, null, { ...link('a', 'pan', 7), controller: 900 }]))).toEqual([link('a', 'pan', 7)]);
    expect([readLinks('{'), readLinks(null), readLinks('{}')]).toEqual([[], [], []]);
  });
});
