import { describe, expect, it } from 'vitest';
import { CHAINS, chainMacros } from '../audio/fx/chains';
import { effectOf, newInsert } from '../audio/fx/registry';
import { fromUnit } from '../audio/fx/types';
import { macroRecipes, macrosOf, mapParam, mapRefusal, removeMacro, renameMacro, replaceChain, setRange, turnMacro, unmap } from './macros';
import { MIDDLE_FORMAT, formatOf, OLD_FORMAT } from './format';
import { addBus, addInserts, copyStrip, pasteStrip, removeBus, removeInsert, restoreBus, setInput, stripOf } from './mixer';
import { duplicateTrack, newProject, newTrack, type Project } from './project';
import { parseProject } from './schema';

const reverb = { ...newInsert('reverb', { mix: 20 }), id: 'r' }, delay = { ...newInsert('delay', { mix: 10 }), id: 'd' };
const song = (): Project => ({ ...newProject(), tracks: [{ ...newTrack('piano', 'A'), id: 'a' }, { ...newTrack('piano', 'B'), id: 'b' }], strips: { a: { inserts: [reverb, delay], sends: [], output: 'master' } } });
const value = (p: Project, insert: string, param: string, ch = 'a') => stripOf(p, ch).inserts.find((i) => i.id === insert)!.params[param];
const first = (p: Project, ch = 'a') => macrosOf(p, ch)[0];

describe('macro knobs', () => {
  it('start where the control is, and move every control on them within its range', () => {
    let p = mapParam(song(), 'a', null, 'r', 'mix');
    expect(first(p)).toMatchObject({ name: 'Mix', value: 0.2 }); expect(value(p, 'r', 'mix')).toBe(20);
    const id = first(p).id;
    p = setRange(mapParam(p, 'a', id, 'd', 'mix'), 'a', id, 'd', 'mix', { from: 0.5, to: 0 });
    p = turnMacro(p, 'a', id, 1); expect([value(p, 'r', 'mix'), value(p, 'd', 'mix')]).toEqual([100, 0]);
    p = turnMacro(p, 'a', id, 0.5); expect([value(p, 'r', 'mix'), value(p, 'd', 'mix')]).toEqual([50, 25]);
    expect(first(renameMacro(p, 'a', id, ' Space ')).name).toBe('Space');
    expect(mapRefusal(p, 'a', null, 'r', 'mix')).not.toBeNull();
    // Taking it off leaves the controls where they are.
    expect(value(removeMacro(p, 'a', id), 'r', 'mix')).toBe(50);
    expect(stripOf(unmap(unmap(p, 'a', id, 'r', 'mix'), 'a', id, 'd', 'mix'), 'a').macros).toBeUndefined();
  });
  it('follow their effects into a saved song, a copied track and a pasted channel, and go with the last of them', () => {
    const p = mapParam(song(), 'a', null, 'r', 'mix'), id = first(p).id;
    const read = parseProject(JSON.parse(JSON.stringify(p)))!;
    expect(first(read)).toEqual(first(p));
    const pasted = pasteStrip(p, 'b', copyStrip(p, 'a')), m = first(pasted, 'b');
    expect(m.id).not.toBe(id);
    const turned = turnMacro(pasted, 'b', m.id, 0.9);
    expect(stripOf(turned, 'b').inserts[0].params.mix).toBeCloseTo(90, 6); expect(value(turned, 'r', 'mix')).toBe(20);
    const twice = duplicateTrack(p, 'a'), copy = twice.tracks.find((t) => !['a', 'b'].includes(t.id))!.id;
    expect(stripOf(turnMacro(twice, copy, first(twice, copy).id, 0.7), copy).inserts[0].params.mix).toBeCloseTo(70, 6);
    const gone = removeInsert(p, 'r');
    expect(formatOf(p)).toBe(MIDDLE_FORMAT); expect(stripOf(gone, 'a').macros).toBeUndefined(); expect(formatOf(gone)).toBe(OLD_FORMAT);
  });
  it('are not heard when a control is added to one that is turned halfway', () => {
    const at = mapParam(song(), 'a', null, 'r', 'mix'), half = turnMacro(at, 'a', first(at).id, 0.5), both = mapParam(half, 'a', first(at).id, 'd', 'mix');
    expect(value(both, 'd', 'mix')).toBe(10);
    const again = turnMacro(both, 'a', first(at).id, 0.5); expect(value(again, 'd', 'mix')).toBeCloseTo(10, 6);
    expect(value(turnMacro(both, 'a', first(at).id, 1), 'd', 'mix')).toBeCloseTo(20, 6);
  });
  it('come back with a bus that is brought back, with its input level', () => {
    const base = addBus(song(), { id: 'bus', name: 'Bus', colour: 0, volume: 1, pan: 0, mute: false, solo: false }), p = setInput(mapParam(addInserts(base, 'bus', [{ ...reverb, id: 'x' }]), 'bus', null, 'x', 'mix'), 'bus', { trim: -6 });
    const back = restoreBus(removeBus(p, 'bus'), p, 'bus');
    expect(stripOf(back, 'bus')).toEqual(stripOf(p, 'bus')); expect(macrosOf(back, 'bus')).toHaveLength(1);
  });
  it('come with every chain, and leave it as it is in the middle', () => {
    for (const c of CHAINS) {
      const macros = chainMacros(c);
      expect(macros.length, c.name).toBeGreaterThan(0);
      for (const m of macros) for (const x of m.maps) {
        const d = effectOf(c.inserts[x.at].type)!.params.find((q) => q.id === x.param)!;
        expect(fromUnit(d, (x.from + x.to) / 2), `${c.name} ${m.name}`).toBeCloseTo(c.inserts[x.at].params[x.param] ?? d.def, 3);
        expect(Math.min(x.from, x.to)).toBeGreaterThanOrEqual(-1e-9); expect(Math.max(x.from, x.to)).toBeLessThanOrEqual(1 + 1e-9);
      }
      const p = replaceChain(song(), 'a', c.inserts.map((i) => newInsert(i.type, { ...i.params })), macros);
      expect(macrosOf(p, 'a')).toHaveLength(macros.length);
      expect(macroRecipes(p, 'a')).toEqual(macros);
    }
  });
});
