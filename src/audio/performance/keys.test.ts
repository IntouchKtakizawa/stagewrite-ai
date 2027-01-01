import { BEHAVIOURS } from './behaviours';
import { SHARED_PARAMS } from './params';
import { describe, expect, it } from 'vitest';
import type { Family } from '../library/types';
import { emptyProject, emptySection, newTrack, setPart } from '../../state/project';
import { CONTROL } from '../../state/schema';
import { newPerformance } from '../../state/performance';
import { makeNote } from '../../music/notes';
import { renderArrangement } from '../arrange';
import { infoOf } from '../library/catalogue';
import { BAR, arrangement, everyBar, mean, play, spread, type Setup, type Written } from './testSong';
import { paramsFor, performed, presetsFor, type PerformedNote } from './index';
import { handsOf, harmony } from './hands';
import { gather } from './human';

const MINE: readonly Family[] = ['piano', 'keys', 'organ', 'mallet', 'bell', 'harp'];
const sec = (tick: number, bpm = 120) => tick * 60 / bpm / 480;
/** Seconds at which a note begins and ends to sound. */
const on = (n: PerformedNote) => sec(n.tick) + n.play!.shift, off = (n: PerformedNote) => on(n) + sec(n.dur);
const key = (n: { tick: number; pitch: number }) => `${n.tick}|${n.pitch}`;
const CHORDS = [0, 9, 5, 7];
const pads = (bars: number, dur = 1700): Written[] => Array.from({ length: bars }, (_, b) => [0, 4, 7, 12].map((i) => ({ pitch: 48 + CHORDS[b % 4] + i, tick: b * BAR, dur }))).flat();
/** Chords in the left hand and a tune in the right. */
const song = (bars: number): Written[] => [...pads(bars, 1800).filter((n) => n.pitch < 64), ...Array.from({ length: bars * 4 }, (_, i) => ({ pitch: 72 + (i * 5) % 12, tick: i * 480, dur: 430 }))];
const roots = (bars: number) => Array.from({ length: bars }, (_, i) => CHORDS[i % 4]);
const noises = (family: Family, notes: Written[], o: Setup) => (performed(arrangement(family, notes, o)).notes as PerformedNote[]).filter((n) => n.play?.noise);
const plain = { accent: 0, phrase: 0, velocity: 0 };

// A dense and awkward passage: wide chords, clusters, repeats, runs and stabs, all of it reproducible.
function thicket(seed: number, count: number): Written[] {
  let x = seed; const r = (n: number) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; };
  const seen = new Set<string>(), out: Written[] = [];
  for (let i = 0; i < count; i++) { const n = { pitch: 24 + r(80), tick: r(64) * 120, dur: 40 + r(1500), vel: 0.1 + r(90) / 100 }; if (!seen.has(key(n))) { seen.add(key(n)); out.push(n); } }
  return out;
}

describe('every keyboard, mallet, bell and harp', () => {
  it.each(MINE)('%s: loses no note and adds none, in every style', (family) => {
    for (const { id, params } of presetsFor(family)) for (const seed of [1, 2, 3]) {
      const notes = thicket(seed, 160), got = play(family, notes, { style: { preset: id }, chords: roots(4), bars: 4 });
      const heard = new Set(got.map(key));
      for (const n of notes) expect(heard.has(key(n)), `${id} ${key(n)}`).toBe(true);
      if (!params.roll || family !== 'mallet') expect(got).toHaveLength(notes.length);
      for (const n of got) { expect(n.vel).toBeGreaterThan(0); expect(n.vel).toBeLessThanOrEqual(1); expect(n.dur).toBeGreaterThan(0); expect(n.play!.shift).toBeGreaterThanOrEqual(-0.04); expect(Number.isFinite(n.play!.shift + n.dur + n.vel + (n.play!.layer ?? 0))).toBe(true); }
    }
  });
  it.each(MINE)('%s: is as written without a human touch, whatever its parameters say', (family) => {
    const notes = thicket(5, 120), full = Object.fromEntries(paramsFor(family).map((d) => [d.id, d.max]));
    for (const o of [{ style: { preset: 'quantized' } }, { human: false, style: { params: full } }] satisfies Setup[]) {
      const got = play(family, notes, { ...o, chords: roots(4), bars: 4 });
      const want = [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
      expect(got.map((n) => [n.pitch, n.tick, n.dur, n.vel, n.play!.shift])).toEqual(want.map((n) => [n.pitch, n.tick, n.dur, n.vel, 0]));
      expect(noises(family, notes, { ...o, chords: roots(4) })).toEqual([]);
    }
  });
  it.each(MINE)('%s: is always the same for the same song, and never changes what is written', (family) => {
    const arr = arrangement(family, thicket(9, 120), { chords: roots(4) }), before = structuredClone(arr.notes), a = performed(arr);
    expect(arr.notes).toEqual(before);
    expect(performed(arrangement(family, thicket(9, 120), { chords: roots(4) })).notes).toEqual(a.notes);
    expect(performed(arrangement(family, thicket(9, 120), { chords: roots(4), seed: 8 })).notes).not.toEqual(a.notes);
  });
  it.each(MINE)('%s: every parameter of its own changes what is heard', (family) => {
    const run = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ pitch: 60 + i * 2, tick: 7 * BAR + i * 60, dur: 50, vel: 0.9 }));
    const notes: Written[] = [...song(7).map((n, i) => ({ ...n, vel: 0.5 + (i % 5) / 10 })), ...pads(7, 1800).filter((n) => n.pitch >= 64), { pitch: 84, tick: 600, dur: 100 }, { pitch: 84, tick: 700, dur: 100 }, ...run];
    const shape = (style: Setup['style']) => JSON.stringify(performed(arrangement(family, notes, { style, chords: roots(8), bars: 8 })).notes);
    const own = BEHAVIOURS[family].params;
    expect(own.length).toBeGreaterThanOrEqual(4); expect(own.length).toBeLessThanOrEqual(9);
    // Some only matter together with another, such as the speed of a roll with its amount.
    const base = { roll: family === 'mallet' ? 100 : 70, soft: 20, ring: 80 };
    const known = new Set(own.map((d) => d.id)), use = Object.fromEntries(Object.entries(base).filter(([k]) => known.has(k)));
    for (const d of own) expect(shape({ params: { ...use, [d.id]: d.min } }), d.id).not.toBe(shape({ params: { ...use, [d.id]: d.max } }));
  });
  it.each(MINE)('%s: every shared parameter it offers changes what is heard', (family) => {
    const shape = (params: Record<string, number>) => JSON.stringify(performed(arrangement(family, [...song(7), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ pitch: 72 + i, tick: 7 * BAR + i * 120, dur: 60 + (i % 3) * 40, vel: 0.7 }))], { style: { params }, chords: roots(8), bars: 8 })).notes);
    for (const d of paramsFor(family).slice(0, paramsFor(family).length - BEHAVIOURS[family].params.length)) expect(shape({ [d.id]: d.min }), d.id).not.toBe(shape({ [d.id]: d.max }));
  });
  it.each(MINE)('%s: has styles that differ, and only name what there is', (family) => {
    const ids = presetsFor(family).map((x) => x.id), defs = new Map([...SHARED_PARAMS, ...paramsFor(family)].map((d) => [d.id, d]));
    expect(new Set(ids).size).toBe(ids.length);
    for (const { id, params } of presetsFor(family)) for (const [k, v] of Object.entries(params)) { const d = defs.get(k); expect(d, `${id}: ${k}`).toBeDefined(); expect(v).toBeGreaterThanOrEqual(d!.min); expect(v).toBeLessThanOrEqual(d!.max); }
    const heard = presetsFor(family).map(({ id }) => JSON.stringify(performed(arrangement(family, song(4), { style: { preset: id }, chords: roots(4) })).notes));
    expect(new Set(heard).size).toBe(ids.length);
  });
  it.each(MINE)('%s: works without recordings, with metres of any kind and without chords', (family) => {
    for (const o of [{ arts: null }, { ts: { num: 7, den: 8 } as const }, { ts: { num: 6, den: 8 } as const, chords: [0, 5] }, { bpm: 40 }, { bpm: 240 }] satisfies Setup[]) expect(play(family, thicket(3, 80), { bars: 10, ...o }).length).toBeGreaterThanOrEqual(75);
    expect(play(family, [])).toEqual([]);
  });
});

describe('two hands', () => {
  const split = (...chords: number[][]) => { const g = gather(chords.flatMap((c, i) => c.map((pitch) => ({ pitch, tick: i * 480, dur: 400 }))) as PerformedNote[]), h = handsOf({ segments: [] }, g); return g.map((x) => [x.filter((n) => h.get(n) === 'left').map((n) => n.pitch), x.filter((n) => h.get(n) === 'right').map((n) => n.pitch)]); };
  it('parts a chord at its gap', () => {
    expect(split([36, 48, 64, 67, 72])).toEqual([[[36, 48], [64, 67, 72]]]);
    expect(split([43, 50, 53, 69, 74])).toEqual([[[43, 50, 53], [69, 74]]]);
  });
  it('gives a low line to the left and a tune to the right', () => {
    expect(split([40], [43], [45]).every(([l, r]) => l.length === 1 && !r.length)).toBe(true);
    expect(split([72], [76], [79]).every(([l, r]) => !l.length && r.length === 1)).toBe(true);
  });
  it('takes no more than a hand can, where two hands can take it', () => {
    for (const [l, r] of split([36, 43, 48, 52, 60, 64, 67, 72], [30, 40, 60, 70], [55, 58, 62, 65, 69, 72])) for (const h of [l, r]) { expect(h.length).toBeLessThanOrEqual(5); if (h.length) expect(h.at(-1)! - h[0]).toBeLessThanOrEqual(16); }
  });
});

describe('a pianist', () => {
  const o: Setup = { chords: roots(16), bars: 16 };
  it('brings out the top of a chord over its middle, and less where the song does so itself', () => {
    const by = (notes: Written[], voicing = 100) => { const got = play('piano', notes, { ...o, style: { params: { ...plain, voicing } } }); const g = gather(got); return { top: mean(g.map((x) => x.at(-1)!.vel)), mid: mean(g.map((x) => x[1].vel)), low: mean(g.map((x) => x[0].vel)) }; };
    const a = by(pads(16)), flat = by(pads(16), 0);
    expect(a.top / a.mid).toBeGreaterThan(1.15); expect(a.low).toBeGreaterThan(a.mid); expect(a.low).toBeLessThan(a.top); expect(flat.top / flat.mid).toBeCloseTo(1, 2);
    const written = by(pads(16).map((n, i) => ({ ...n, vel: i % 4 === 3 ? 0.9 : 0.6 })));
    expect(written.top / written.mid).toBeLessThan(0.9 / 0.6 * 1.05);
  });
  it('strikes the melody some milliseconds before the rest', () => {
    const g = gather(play('piano', pads(16), { ...o, style: { params: { lead: 20 } } })), ahead = g.map((x) => mean(x.slice(0, -1).map((n) => n.play!.shift)) - x.at(-1)!.play!.shift);
    expect(mean(ahead) * 1000).toBeGreaterThan(13); expect(mean(ahead) * 1000).toBeLessThan(27);
    // And the fingers below it are never quite together.
    expect(mean(g.map((x) => spread(x.slice(0, -1).map((n) => n.play!.shift))))).toBeGreaterThan(0.0005);
  });
  it('rolls from the bottom to the top when asked, and always what no hand can reach', () => {
    const rising = (x: PerformedNote[]) => x.every((n, i) => !i || n.play!.shift > x[i - 1].play!.shift);
    const all = gather(play('piano', pads(16), { ...o, style: { params: { roll: 100, rollspeed: 30 } } }));
    expect(all.every(rising)).toBe(true); expect(mean(all.map((x) => x[3].play!.shift - x[0].play!.shift))).toBeGreaterThan(0.07);
    expect(gather(play('piano', pads(16), o)).every((x) => Math.abs(x[3].play!.shift - x[0].play!.shift) < 0.035)).toBe(true);
    const wide = play('piano', [36, 57, 76, 81].map((pitch) => ({ pitch, tick: 0, dur: 1800 })), { chords: [0] });
    expect(wide[1].play!.shift - wide[0].play!.shift).toBeGreaterThan(0.02);
  });
  it('strikes a repeated key lighter, and ends the stroke before it', () => {
    const notes = Array.from({ length: 64 }, (_, i) => ({ pitch: 60, tick: i * 240, dur: 200 })), got = play('piano', notes, { chords: roots(8), style: { params: { ...plain, pedal: 100 } } });
    expect(mean(got.filter((_, i) => i % 2).map((n) => n.vel))).toBeLessThan(mean(got.filter((_, i) => i % 2 === 0).map((n) => n.vel)) * 0.97);
    for (const n of got) expect(n.dur).toBeLessThanOrEqual(241);
    expect(got.map((n) => n.play!.rr)).toEqual(notes.map((_, i) => i));
  });
  it('joins what is nearly joined, and leaves stabs and staccato short', () => {
    const line = (dur: number, legato: number, touch?: Written['touch']) => play('piano', [60, 64, 67, 71, 72].map((pitch, i) => ({ pitch, tick: i * 480, dur, ...(touch && { touch }) })), { bars: 2, style: { params: { legato, pedal: 0, duration: 0 } } })[1].dur;
    expect(line(400, 100)).toBeGreaterThan(480); expect(line(400, 0)).toBe(400); expect(line(100, 100)).toBe(100);
    expect(line(400, -100)).toBeLessThan(200); expect(line(400, 0, { art: 'staccato' })).toBeLessThan(260); expect(line(400, 0, { art: 'legato' })).toBeGreaterThan(480);
  });
  it('plays darker with the soft pedal, and with its own recordings where there are some', () => {
    const soft = { style: { params: { soft: 80 } } };
    for (const n of play('piano', pads(2), soft)) expect(n.play!.layer!).toBeLessThan(n.vel * 0.9);
    for (const n of play('piano', pads(2), { ...soft, arts: ['sustain', 'soft'] })) expect(n.play!).toMatchObject({ art: 'soft' });
    expect(play('piano', pads(2)).some((n) => n.play!.layer !== undefined || n.play!.art)).toBe(false);
  });
});

describe('the sustain pedal', () => {
  const full: Setup = { chords: roots(8), bars: 8, style: { params: { pedal: 100 } } };
  it('joins chords at every change of harmony, and never mixes them', () => {
    const got = gather(play('piano', pads(8, 900), full));
    got.slice(0, -1).forEach((g, i) => {
      const next = Math.min(...got[i + 1].map(on));
      for (const n of g) { expect(n.held).toBeDefined(); expect(sec(n.held!)).toBeLessThan(1.1); expect(n.play!.pedal).toBe(1); expect(off(n)).toBeGreaterThan(next); expect(off(n)).toBeLessThan(next + 0.06); }
    });
  });
  it('presses and lifts the foot once for each of them, in that order', () => {
    const got = noises('piano', pads(8, 900), full), ups = got.filter((n) => n.play!.noise === 'pedal-up'), downs = got.filter((n) => n.play!.noise === 'pedal-down');
    expect(downs).toHaveLength(8); expect(ups.length).toBeGreaterThanOrEqual(7);
    downs.forEach((d, i) => { const after = sec(d.tick - i * BAR); expect(after).toBeGreaterThan(0.05); expect(after).toBeLessThan(0.2); if (i) expect(ups[i - 1].tick).toBeLessThan(d.tick); });
    for (const n of got) expect(n.vel).toBeLessThan(0.4);
    expect(noises('piano', pads(8, 900), { ...full, arts: null })).toEqual([]);
    expect(noises('piano', pads(8, 900), { ...full, style: { params: { pedal: 100, pedalnoise: 0 } } })).toEqual([]);
  });
  it('changes within a bar when the chords do', () => {
    const arr = arrangement('piano', [0, 1, 2, 3].flatMap((h) => [0, 4, 7].map((i) => ({ pitch: 52 + h * 3 + i, tick: h * 960, dur: 500 }))), { style: { params: { pedal: 100 } } });
    const chords = [0, 1, 2, 3].map((h) => ({ sectionIndex: 0, chordIndex: h, start: h * 960, length: 960, chord: { id: `${h}`, root: h * 3, quality: '' as const, beats: 2 } }));
    const got = gather((performed({ ...arr, chords }).notes as PerformedNote[]).filter((n) => !n.play!.noise));
    got.slice(0, 3).forEach((g, i) => { for (const n of g) { expect(off(n)).toBeGreaterThan(sec((i + 1) * 960) - 0.03); expect(off(n)).toBeLessThan(sec((i + 1) * 960) + 0.1); } });
  });
  it('goes with a chord that is struck ahead of its bar', () => {
    const early = [...pads(1, 1600), ...[53, 57, 60].map((pitch) => ({ pitch, tick: BAR - 240, dur: 2000 }))], got = play('piano', early, { ...full, chords: [0, 5], bars: 2 });
    for (const n of got.filter((x) => x.tick === 0)) expect(off(n)).toBeLessThan(sec(BAR - 240) + 0.1);
  });
  it('lets go where the harmony changes and nothing is struck', () => {
    const got = play('piano', pads(1, 900), { ...full, chords: [0, 5], bars: 2 });
    for (const n of got) expect(off(n)).toBeLessThan(sec(BAR) + 0.1);
  });
  it('does not catch keys that came up before it went down, nor wet what is chopped', () => {
    const chops = Array.from({ length: 16 }, (_, i) => [60, 64, 67].map((pitch) => ({ pitch, tick: i * 480, dur: 90 }))).flat();
    for (const n of play('piano', chops, { ...full, chords: [0, 9, 5, 7] })) expect(n.held).toBeUndefined();
  });
  it('leaves fast steps clean', () => {
    const scale = Array.from({ length: 32 }, (_, i) => ({ pitch: 60 + [0, 2, 4, 5, 7, 9, 11, 12][i % 8], tick: i * 120, dur: 110 }));
    for (const n of play('piano', scale, { ...full, chords: [0, 0] })) expect(n.held).toBeUndefined();
  });
  it('holds for a while and then fades when it is pressed half way', () => {
    const half = play('piano', pads(4, 600), { chords: roots(4), style: { params: { pedal: 50 } } })[0], whole = play('piano', pads(4, 600), { ...full, chords: roots(4), bars: 4 })[0];
    expect(half.held).toBeDefined(); expect(half.dur).toBeLessThan(whole.dur - 300); expect(half.dur).toBeGreaterThan(half.held!);
    expect(off(half) + half.play!.release!).toBeLessThan(off(whole) + 0.02); expect(half.play!.pedal).toBe(0.5);
  });
  it('is left alone where the song has one of its own', () => {
    const base = emptyProject(), track = newTrack('piano', 'Keys'), notes = [60, 64, 67].map((pitch) => makeNote({ pitch, start: 0, dur: 300, vel: 90 }));
    let p = { ...base, performance: newPerformance(3), tracks: [track], sections: [emptySection('A', 2), emptySection('B', 2)] };
    p = setPart(setPart(p, 0, track.id, notes), 1, track.id, notes) as typeof p;
    p = { ...p, sections: p.sections.map((s, i) => (i ? s : { ...s, controls: { [track.id]: [{ tick: 0, control: CONTROL.sustain, value: 1 }, { tick: 1000, control: CONTROL.sustain, value: 0 }] } })) };
    const arr = renderArrangement(p), got = (performed(arr).notes as PerformedNote[]).filter((n) => !n.play!.noise), own = got.filter((n) => n.tick === 0), second = got.filter((n) => n.tick > 0);
    for (const n of own) expect(n).toMatchObject({ dur: 1000, held: 300, play: { pedal: 1 } });
    expect(second).toHaveLength(3); for (const n of second) expect(n.dur).toBeGreaterThan(1000);
  });
  it('knows a change of harmony from the same chord again', () => {
    const c = (i: number, root: number) => ({ sectionIndex: 0, chordIndex: i, start: i * BAR, length: BAR, chord: { id: `${i}`, root, quality: '' as const, beats: 4 } });
    expect(harmony({ segments: [], chords: [c(0, 0), c(1, 0), c(2, 5)] })).toEqual([0, 2 * BAR]);
  });
});

describe('an electric piano', () => {
  it('barks when it is struck hard and not when it is touched', () => {
    const got = (vel: number, bark: number) => play('keys', pads(4).map((n) => ({ ...n, vel })), { style: { params: { ...plain, voicing: 0, bark } } });
    for (const n of got(0.9, 100)) expect(n.play!.layer!).toBeGreaterThan(Math.min(0.99, n.vel + 0.02));
    expect(mean(got(0.85, 100).map((n) => n.vel))).toBeGreaterThan(mean(got(0.85, 0).map((n) => n.vel)) * 1.03);
    expect(got(0.4, 100)).toEqual(got(0.4, 0));
  });
  it('uses less pedal than a piano', () => {
    const rings = (f: Family) => mean(play(f, pads(8, 800), { chords: roots(8) }).map((n) => n.dur));
    expect(rings('keys')).toBeLessThan(rings('piano'));
  });
});

describe('an organist', () => {
  const o: Setup = { chords: roots(8), bars: 8 };
  it('has one strength whatever was written, and presses chords down together', () => {
    const notes = pads(8).map((n, i) => ({ ...n, vel: 0.4 + (i % 4) / 10 })), got = gather(play('organ', notes, { ...o, style: { params: { expression: 0 } } }));
    expect(spread(got.flat().map((n) => n.vel))).toBeLessThan(0.001); expect(got[0][0].vel).toBeCloseTo(0.55, 3);
    for (const g of got) expect(Math.max(...g.map((n) => n.play!.shift)) - Math.min(...g.map((n) => n.play!.shift))).toBeLessThanOrEqual(0.0011);
  });
  it('binds chords, and lets a repeated key come up first', () => {
    const got = gather(play('organ', pads(8, 1800), o));
    got.slice(0, -1).forEach((g, i) => { for (const n of g) { const again = got[i + 1].some((x) => x.pitch === n.pitch); if (again) expect(n.dur).toBeLessThan(BAR - 20); else expect(n.dur).toBeGreaterThan(BAR); } });
    for (const n of got.flat()) expect(n.held).toBeUndefined();
  });
  it('moves the swell pedal over the phrase, the same for every key', () => {
    const got = gather(play('organ', pads(4), { chords: roots(4), style: { params: { expression: 150, contact: 0, duration: 0 } } }));
    for (const g of got) { expect(spread(g.map((n) => n.vel))).toBeLessThan(1e-9); expect(g[0].play!.swell).toBeDefined(); for (const n of g) n.play!.swell!.forEach((x, i) => expect(x[1]).toBeCloseTo(g[0].play!.swell![i][1], 2)); }
    expect(got[2][0].vel).toBeGreaterThan(got[0][0].vel * 1.02);
  });
});

describe('mallets', () => {
  const quiet = { ...plain, pedal: 0, damp: 0 };
  it('take turns, and the left hand is a little lighter', () => {
    const got = play('mallet', Array.from({ length: 32 }, (_, i) => ({ pitch: 60, tick: i * 120, dur: 100 })), { style: { params: quiet } });
    expect(mean(got.filter((_, i) => i % 2).map((n) => n.vel))).toBeCloseTo(0.65 * 0.92, 2); expect(mean(got.filter((_, i) => i % 2 === 0).map((n) => n.vel))).toBeCloseTo(0.65, 2);
    expect(got.map((n) => n.play!.rr)).toEqual(got.map((_, i) => i));
  });
  it('are two or four: more bars than that follow at once', () => {
    const late = (mallets: number) => { const got = play('mallet', pads(1), { style: { params: { ...quiet, mallets } } }); return got[2].play!.shift - got[1].play!.shift; };
    expect(late(1)).toBeLessThan(0.02); expect(late(0)).toBeGreaterThan(0.04);
  });
  it('roll long notes only when asked, both hands in turn and never louder than the note', () => {
    const notes = [{ pitch: 60, tick: 0, dur: 1900 }, { pitch: 64, tick: BAR, dur: 200 }];
    expect(play('mallet', notes)).toHaveLength(2);
    const got = play('mallet', notes, { style: { params: { ...quiet, roll: 60, rollspeed: 12 } } }), strokes = got.filter((n) => n.pitch === 60);
    expect(strokes).toHaveLength(23); expect(got.filter((n) => n.pitch === 64)).toHaveLength(1);
    for (const n of strokes.slice(1)) expect(n.vel).toBeLessThan(strokes[0].vel);
    strokes.slice(1).forEach((n, i) => expect(n.tick - strokes[i].tick).toBe(strokes[i].dur)); expect(strokes.at(-1)!.tick + strokes.at(-1)!.dur).toBeCloseTo(strokes[0].tick + 1900, -2);
    const pair = play('mallet', [60, 67].map((pitch) => ({ pitch, tick: 0, dur: 1900 })), { style: { params: { ...quiet, roll: 60 } } });
    expect(new Set(pair.slice(2).map((n) => n.tick)).size).toBe(pair.length - 2);
  });
  it('let the bars ring to the change of harmony, and damp the neighbours of a line', () => {
    const ring = play('mallet', [{ pitch: 60, tick: 0, dur: 300 }, { pitch: 67, tick: 480, dur: 300 }], { chords: [0], style: { params: { pedal: 100, damp: 0 } } });
    expect(ring[0].dur).toBeGreaterThan(1200);
    const step = (damp: number) => play('mallet', [{ pitch: 60, tick: 480, dur: 300 }, { pitch: 62, tick: 720, dur: 900 }], { chords: [0], style: { params: { pedal: 100, damp } } })[0].dur;
    expect(step(100)).toBeLessThan(330); expect(step(0)).toBeGreaterThan(1000);
  });
  it('are soft or hard by the recording that answers', () => {
    const layer = (hardness: number) => play('mallet', pads(1), { style: { params: { hardness } } })[0].play!.layer;
    expect(layer(0)).toBeUndefined(); expect(layer(-100)!).toBeLessThan(0.45); expect(layer(100)!).toBeGreaterThan(0.75);
  });
});

describe('bells', () => {
  it('are struck by two hands that need their time', () => {
    const got = play('bell', pads(1), { style: { params: { ...plain, reach: 70 } } }), t = got.map(on).sort((a, b) => a - b);
    for (let i = 2; i < t.length; i++) expect(t[i] - t[i - 2]).toBeGreaterThan(0.065);
    const slow = play('bell', [0, 1, 2, 3].map((i) => ({ pitch: 72 + i, tick: i * 480 })), { style: { params: { ...plain, timing: 0, groove: 0, reach: 70 } } });
    for (const n of slow) expect(Math.abs(n.play!.shift)).toBeLessThan(0.001);
  });
  it('ring, until the harmony changes if that is asked for', () => {
    const dur = (params: Record<string, number>) => play('bell', [{ pitch: 72, tick: 0, dur: 200 }], { chords: [0, 5, 7], bars: 3, style: { params } })[0];
    expect(dur({ ring: 0 }).held).toBeUndefined(); expect(sec(dur({ ring: 100 }).dur)).toBeGreaterThan(3.5); expect(dur({ ring: 100, damp: 100 }).dur).toBe(BAR); expect(dur({ ring: 100 }).held).toBeLessThan(260);
  });
  it('never sound twice the same', () => {
    const got = play('bell', Array.from({ length: 32 }, (_, i) => ({ pitch: 72, tick: i * 480 })), {});
    expect(new Set(got.map((n) => n.play!.layer)).size).toBe(32); expect(got.map((n) => n.play!.rr)).toEqual(got.map((_, i) => i));
  });
});

describe('a harp', () => {
  it('rolls most chords upward, within the time there is', () => {
    const wide = (bpm: number, roll: number) => gather(play('harp', everyBar(32, [[48, 0, 400], [55, 0, 400], [60, 0, 400], [64, 0, 400]]), { bpm, style: { params: { roll } } })).map((g) => g[3].play!.shift - g[0].play!.shift);
    expect(wide(100, 75).filter((x) => x > 0.06).length).toBeGreaterThan(18); expect(wide(100, 75).some((x) => x < 0.02)).toBe(true);
    for (const x of wide(100, 100)) expect(x).toBeGreaterThan(0.06); for (const x of wide(100, 0)) expect(x).toBeLessThan(0.02);
    const fast = gather(play('harp', Array.from({ length: 16 }, (_, i) => [48, 55, 60, 64, 67].map((pitch) => ({ pitch, tick: i * 120, dur: 100 }))).flat(), { style: { params: { roll: 100 } } }));
    for (const g of fast.slice(0, -1)) expect(g.at(-1)!.play!.shift - g[0].play!.shift).toBeLessThan(0.075);
  });
  it('lets strings ring until they are plucked again or the harmony changes', () => {
    const notes = [{ pitch: 48, tick: 0, dur: 200 }, { pitch: 55, tick: 240, dur: 200 }, { pitch: 48, tick: 960, dur: 200 }], got = play('harp', notes, { chords: [0, 5], bars: 2, style: { params: { damp: 100 } } });
    expect(got.map((n) => n.dur)).toEqual([960, BAR - 240, 960]);
  });
  it('draws fast steps into a glissando when asked, and leaves slow ones alone', () => {
    const run = (gap: number) => Array.from({ length: 12 }, (_, i) => ({ pitch: 60 + i * 2, tick: i * gap, dur: gap }));
    const p = (gliss: number) => ({ style: { params: { ...plain, gliss } } }), a = play('harp', run(60), p(100)), b = play('harp', run(60), p(0));
    const times = a.map(on), steps = times.slice(1).map((t, i) => t - times[i]);
    // It gathers speed, swells and arrives where it was written to.
    expect(mean(steps.slice(0, 3))).toBeGreaterThan(0); expect(steps[0]).toBeGreaterThan(0); expect(a.at(-1)!.vel).toBeGreaterThan(a[1].vel * 1.3); expect(on(a.at(-1)!)).toBeCloseTo(on(b.at(-1)!), 6); expect(steps.every((x) => x > 0)).toBe(true);
    expect(play('harp', run(240), p(100))).toEqual(play('harp', run(240), p(0)));
  });
});

it('the concert grand of the library is played with its pedal', () => {
  const grand = infoOf('grand-salamander')!;
  expect(grand.family).toBe('piano');
  const arr = arrangement('piano', pads(4, 900), { chords: roots(4) }), got = performed({ ...arr, patches: { t1: { type: 'samples', name: grand.name, set: grand.id, params: {} } } }).notes as PerformedNote[];
  expect(got.filter((n) => n.play?.noise).length).toBeGreaterThan(6); expect(got.filter((n) => n.held !== undefined).length).toBe(16);
});
