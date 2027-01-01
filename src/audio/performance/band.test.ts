import { BEHAVIOURS } from './behaviours';
import { afterAll, describe, expect, it } from 'vitest';
import { ARTICULATIONS } from '../../state/performance';
import type { RenderedNote } from '../arrange';
import type { Family } from '../library/types';
import { kindOf, type Kind } from './hits';
import { paramsFor, performed, presetsFor } from './index';
import { SHARED_PARAMS } from './params';
import { SHARED_PRESETS } from './presets';
import { fakeSet, play, song, written, type Line } from './testBand';
import { EARLIEST, type PerformedNote } from './types';

const FAMILIES: Family[] = ['strings', 'brass', 'woodwind', 'drums', 'percussion', 'electronic'];
const gone = [
  ...FAMILIES.flatMap((f) => [fakeSet(`${f}-all`, f, ARTICULATIONS), fakeSet(`${f}-plain`, f)]),
  fakeSet('solo', 'strings', ['sustain', 'legato', 'staccato'], { tags: ['solo'] }), fakeSet('clarinet', 'woodwind', ['sustain'], { tags: ['clarinet'] }),
];
afterAll(() => gone.forEach((g) => g()));
const Q = 480, S = 120, BAR = 1920;
const end = (n: PerformedNote) => n.tick + n.dur;

// ---------- material for every family ----------
/** Quarters, a run, repeated notes, a long note, a rest, a chord and an accent: something for every habit. */
const melody: Line[] = [
  [0, Q, 60, 0.6], [Q, Q, 62, 0.6], [2 * Q, 240, 64, 0.6], [2 * Q + 240, 240, 65, 0.6], [3 * Q, 200, 65, 0.6], [3 * Q + 240, 100, 65, 0.5],
  [BAR, 2 * BAR - 480, 72, 0.5], [3 * BAR, Q, 67, 0.95], [3 * BAR + Q, 2 * Q, 60, 0.7], [3 * BAR + Q, 2 * Q, 64, 0.7], [3 * BAR + Q, 2 * Q, 67, 0.7], [4 * BAR, 2 * Q, 72, 0.7], [4 * BAR + 2 * Q, Q, 60, 0.7], [4 * BAR + 3 * Q + S, 2 * S, 62, 0.7],
];
/** Two bars of a beat in sixteenths with a snare alone on the fourth beat, a fill and a fast roll. */
const beat: Line[] = [
  ...[0, 1, 2, 3].flatMap((b): Line[] => [...[0, 2, 4, 6, 8, 10].map((s): Line => [b * BAR + s * S, 60, 42, 0.8]), [b * BAR, 60, 36, 1], [b * BAR + 8 * S, 60, 36, 1], [b * BAR + 4 * S, 60, 38, 1], [b * BAR + 12 * S, 60, 38, 1]]),
  ...[0, 1, 2, 3].map((i): Line => [4 * BAR + i * S, 60, i % 2 ? 38 : 48, 0.75]), [4 * BAR + Q, 60, 49, 0.9], ...[0, 1, 2, 3, 4, 5].map((i): Line => [4 * BAR + 2 * Q + i * 40, 20, 42, 0.8]), [5 * BAR + 2 * S, 60, 51, 0.7], [5 * BAR + 4 * S, 60, 38, 0.2],
];
const songOf = (f: Family) => written(f === 'drums' || f === 'percussion' ? beat : f === 'electronic' ? [...melody, ...beat.map(([t, ...r]): Line => [t + 6 * BAR, ...r])] : melody);
const plain = (notes: readonly PerformedNote[]) => notes.map(({ tick, dur, pitch, vel, play: p }) => [tick, pitch, +dur.toFixed(3), +vel.toFixed(5), +(p?.shift ?? 0).toFixed(6)]);

describe.each(FAMILIES)('%s', (f) => {
  const own = paramsFor(f).slice(SHARED_PARAMS.length), all = (pick: 'min' | 'max') => Object.fromEntries(own.map((d) => [d.id, d[pick]]));

  it('names parameters and styles that do not hide the shared ones', () => {
    expect(new Set(paramsFor(f).map((d) => d.id)).size).toBe(paramsFor(f).length);
    expect(new Set(presetsFor(f).map((d) => d.id)).size).toBe(presetsFor(f).length);
    for (const d of own) { expect(d.id).toMatch(/^[A-Za-z0-9]+$/); expect(d.def).toBeGreaterThanOrEqual(d.min); expect(d.def).toBeLessThanOrEqual(d.max); }
    for (const s of presetsFor(f).slice(0, -SHARED_PRESETS.length)) for (const [id, v] of Object.entries(s.params)) {
      const d = paramsFor(f).find((x) => x.id === id);
      expect(d, `${s.id} ${id}`).toBeDefined(); expect(v).toBeGreaterThanOrEqual(d!.min); expect(v).toBeLessThanOrEqual(d!.max);
    }
  });
  it.each(own.map((d) => d.id))('does something with %s', (id) => {
    const d = own.find((x) => x.id === id)!, at = (v: number) => JSON.stringify(play(songOf(f), { set: f === 'strings' && id === 'bow' ? 'solo' : `${f}-all`, style: { params: { ...(id === 'gap' ? { breath: 1.5 } : {}), [id]: v } } }));
    expect(at(d.min)).not.toBe(at(d.max));
  });
  it.each(['articulation', 'accent', 'phrase', 'velocity', 'timing', 'groove', 'tight', 'push', 'swing'].filter((id) => !BEHAVIOURS[f].without?.includes(id)))('follows the shared %s', (id) => {
    // A machine follows it as far as it is let off the grid, and the loudest things in a bar of drums are hi-hats.
    const at = (v: number) => JSON.stringify(play(songOf(f), { set: `${f}-all`, style: { params: { [id]: v, ...(f === 'electronic' ? { loosen: 100 } : {}) } } }));
    expect(at(id === 'push' ? -30 : 0)).not.toBe(at(id === 'push' ? 30 : id === 'articulation' ? 200 : 100));
  });
  it.each([`${f}-all`, `${f}-plain`, ''])('leaves everything as it is written without the human touch (%s)', (set) => {
    for (const style of [{ params: { human: 0, ...all('max') } }, { params: { human: 0, ...all('min') } }, { preset: 'quantized' }]) {
      const notes = songOf(f);
      expect(plain(play(notes, { set: set || undefined, patch: set ? undefined : 'synth', style }))).toEqual(plain([...notes].sort((a, b) => a.tick - b.tick)));
    }
    expect(plain(play(songOf(f), { set: set || undefined, human: false, style: { params: all('max') } }))).toEqual(plain(songOf(f).sort((a, b) => a.tick - b.tick)));
  });
  it('is the same every time, follows the seed, and changes no written note', () => {
    const notes = songOf(f), copy = structuredClone(notes), a = song(notes, { set: `${f}-all`, style: { params: all('max') } });
    const first = JSON.stringify(performed(a).notes);
    expect(JSON.stringify(play(songOf(f), { set: `${f}-all`, style: { params: all('max') } }))).toBe(first);
    expect(JSON.stringify(play(songOf(f), { set: `${f}-all`, style: { params: all('max') }, seed: 8 }))).not.toBe(first);
    expect(notes).toEqual(copy);
  });
  it('stays within what can be played back', () => {
    for (const style of [...presetsFor(f).map((x) => ({ preset: x.id })), { params: { human: 200, ...all('max') } }, { params: { human: 200, ...all('min') } }]) for (const set of [`${f}-all`, `${f}-plain`, undefined])
      for (const n of play(songOf(f), { set, patch: set ? undefined : 'pads', style })) {
        expect(n.vel).toBeGreaterThan(0); expect(n.vel).toBeLessThanOrEqual(1); expect(n.dur).toBeGreaterThanOrEqual(20); expect(Number.isInteger(n.pitch) && Number.isInteger(n.tick)).toBe(true);
        expect(n.play!.shift).toBeGreaterThanOrEqual(-EARLIEST); expect(n.play!.shift).toBeLessThan(0.1);
        for (const [x, g] of n.play!.swell ?? []) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); expect(g).toBeGreaterThan(0); }
      }
  });
  it('keeps to what is written about a note, and asks only for what was recorded', () => {
    const notes = written([[0, 100, 60, 0.9, { art: 'sustain', stroke: 'up' }], [Q, 100, 62, 0.9], [2 * Q, 100, 62, 0.2]]), [first] = play(notes, { set: `${f}-all` });
    expect(first.play).toMatchObject({ art: 'sustain', stroke: 'up' });
    expect(play(songOf(f), { set: `${f}-plain`, style: { params: all('max') } }).every((n) => n.play!.art === undefined || n.play!.art === 'sustain')).toBe(true);
  });
  it('never plays one recording twice in a row, also when it was not recorded for both strokes', () => {
    for (const set of [`${f}-all`, `${f}-plain`]) {
      const last = new Map<string, number>();
      for (const n of play(songOf(f), { set })) { const k = `${n.pitch}|${n.play!.art === 'sustain' ? '' : n.play!.art ?? ''}`; if (last.has(k)) expect(n.play!.rr).toBe(last.get(k)! + 1); last.set(k, n.play!.rr); }
    }
  });
});

// ---------- bowed ----------
describe('bows', () => {
  const run = (lines: Line[], params = {}, set = 'strings-all', bpm = 120) => play(written(lines), { set, bpm, style: { params } });
  const eighths: Line[] = Array.from({ length: 16 }, (_, i) => [i * 240, 240, 60 + (i % 5)]);
  it('joins what touches on one bow, and turns when the bow is used up', () => {
    const out = run(eighths, { bow: 1 });
    expect(out[0].play!.from).toBeUndefined();
    expect(out[1].play).toMatchObject({ art: 'legato', from: { pitch: 60, glide: 0 }, stroke: out[0].play!.stroke });
    let used = 0;
    out.forEach((n, i) => {
      if (n.play!.from) { used += 0.25; expect(n.play!.stroke).toBe(out[i - 1].play!.stroke); } else { used = 0.25; if (i) expect(n.play!.stroke).not.toBe(out[i - 1].play!.stroke); }
      expect(used).toBeLessThanOrEqual(1);
      // Held until the next has come in, whatever both hands stray.
      const next = out[i + 1];
      if (next?.play!.from) expect(end(n) / 960 + n.play!.shift).toBeGreaterThan(next.tick / 960 + next.play!.shift);
    });
    expect(out.filter((n) => !n.play!.from).length).toBeGreaterThanOrEqual(4);
  });
  it('alternates separate bows', () => {
    const out = run(eighths, { legato: 0 });
    out.forEach((n, i) => { expect(n.play!.from).toBeUndefined(); expect(n.play!.stroke).toBe(i % 2 ? 'up' : 'down'); });
  });
  it('does not slur repeated notes, accents, chords, notes after a rest or into a new section', () => {
    expect(run([[0, 480, 60], [480, 480, 60]])[1].play!.from).toBeUndefined();
    expect(run([[0, 480, 60, 0.6], [480, 480, 62, 0.95]])[1].play!.from).toBeUndefined();
    expect(run([[0, 480, 60], [480, 480, 62], [480, 480, 65]]).some((n) => n.play!.from)).toBe(false);
    expect(run([[0, 200, 60], [960, 480, 62]])[1].play!.from).toBeUndefined();
    expect(play(written([[0, BAR, 60], [BAR, 480, 62]]), { set: 'strings-all', bars: 1, style: { params: { bow: 8 } } })[1].play!.from).toBeUndefined();
    // A voice that is held below is not the note before.
    expect(run([[0, BAR, 48], [480, 480, 62]])[1].play!.from).toBeUndefined();
  });
  it('plays what is short by its seconds and not by its value', () => {
    const line: Line[] = [[0, 140, 60], [480, 140, 60], [960, 960, 64]];
    expect(run(line).map((n) => n.play!.art)).toEqual(['staccato', 'staccato', undefined]);
    expect(run(line, {}, 'strings-all', 200)[0].play!.art).toBe('spiccato');
    expect(run(line, {}, 'strings-all', 50)[0].play!.art).toBeUndefined();
    const without = run(line, {}, 'strings-plain');
    expect(without[0].play!.art).toBeUndefined(); expect(without[0].dur).toBeLessThan(115);
  });
  it('accents hard, plucks and trembles when it is asked to', () => {
    expect(run([[0, 400, 60, 0.5], [480, 400, 60, 0.95]])[1].play!.art).toBe('marcato');
    expect(run(eighths, { manner: 1 }).every((n) => n.play!.art === 'pizzicato' && !n.play!.from)).toBe(true);
    expect(run(eighths, { manner: 2 }).every((n) => n.play!.art === 'tremolo')).toBe(true);
    expect(run([[0, 480, 60, 0.7, { art: 'pizzicato' }]])[0].play).toMatchObject({ art: 'pizzicato' });
    expect(run([[0, 480, 60, 0.7, { art: 'pizzicato' }]])[0].play!.swell).toBeUndefined();
  });
  it('enters softly, grows and dies away in long notes only, and shakes them late', () => {
    const [long, short] = run([[0, 2 * BAR, 60, 0.4], [2 * BAR + 480, 240, 60, 0.4]]), s = long.play!.swell!;
    expect(s[0][1]).toBeLessThan(0.7); expect(s[2][1]).toBeGreaterThan(1); expect(s.at(-1)![1]).toBeLessThan(0.9);
    expect(short.play!.swell).toBeUndefined(); expect(short.play!.vibrato).toBeUndefined();
    expect(long.play!.vibrato!.delay).toBeGreaterThan(0.3);
  });
  it('turns the bow of one player inside a long note, without a gap', () => {
    const out = run([[0, 4 * BAR, 60]], { bow: 2 }, 'solo');
    expect(out).toHaveLength(4);
    out.forEach((n, i) => { if (!i) return; expect(n.play!.from).toEqual({ pitch: 60, glide: 0 }); expect(n.play!.stroke).not.toBe(out[i - 1].play!.stroke); expect(end(out[i - 1])).toBeGreaterThan(n.tick); });
    expect(Math.abs(end(out[3]) - 4 * BAR)).toBeLessThan(BAR * 0.5);
    expect(run([[0, 4 * BAR, 60]], { bow: 2 })).toHaveLength(1);
  });
  it('divides a section on chords, softer but not gentler, and lets it begin further apart than one player', () => {
    const chord: Line[] = Array.from({ length: 32 }, (_, i) => [Math.floor(i / 4) * BAR, BAR - 480, 48 + (i % 4) * 5, 0.7] as const);
    const out = run(chord), whole = run(chord, { divisi: 0 }), mean = (l: PerformedNote[]) => l.reduce((a, n) => a + n.vel, 0) / l.length;
    expect(mean(out)).toBeLessThan(mean(whole) * 0.8); expect(out[0].play!.layer).toBeCloseTo(whole[0].vel, 5);
    const apart = (l: PerformedNote[]) => Math.max(...Array.from({ length: 8 }, (_, i) => { const x = l.filter((n) => n.tick === i * BAR).map((n) => n.play!.shift); return Math.max(...x) - Math.min(...x); }));
    expect(apart(out)).toBeGreaterThan(apart(run(chord, {}, 'solo')) * 1.5);
  });
  it('slides only between joined notes that lie apart', () => {
    const out = run([[0, 480, 60], [480, 480, 67], [960, 480, 68]], { slide: 100, legato: 200, bow: 8 });
    expect(out[1].play!.from!.glide).toBeGreaterThan(0.1); expect(out[2].play!.from!.glide).toBe(0);
  });
});

// ---------- blown ----------
describe.each(['brass', 'woodwind'] as const)('the breath of %s', (f) => {
  const run = (lines: Line[], params = {}, set = `${f}-all`) => play(written(lines), { set, style: { params } });
  const line: Line[] = Array.from({ length: 64 }, (_, i) => [i * 480, 480, 60 + [0, 2, 4, 5, 7, 5, 4, 2][i % 8]]);
  const stops = (out: PerformedNote[], least: number) => out.filter((n, i) => out[i + 1] && (out[i + 1].tick - end(n)) / 960 > least).map((n) => out[out.indexOf(n) + 1].tick);
  it('is taken before the air is used up, at the beginning of a bar where it can be', () => {
    const at = [0, ...stops(run(line, { breath: 4, human: 50, duration: 0 }), 0.06), 64 * 480];
    expect(at.length).toBeGreaterThan(7);
    at.forEach((t, i) => { if (i) expect((t - at[i - 1]) / 960).toBeLessThanOrEqual(4.5); });
    expect(at.slice(1, -1).filter((t) => t % BAR === 0).length).toBeGreaterThan((at.length - 2) * 0.6);
    expect(stops(run(line, { breath: 15, human: 50, duration: 0 }), 0.06).length).toBeLessThan(at.length / 2);
  });
  it('is not needed where the music rests', () => {
    const rests = line.filter((_, i) => i % 4 !== 3).map(([t, d, p]): Line => [t, d, p]);
    expect(stops(run(rests, { breath: 5, human: 50, duration: 0 }), 0.06).every((t) => t % BAR === 0)).toBe(true);
  });
  it('never takes a note away or more than half of one', () => {
    const out = run(line, { breath: 1.5, gap: 500 });
    expect(out).toHaveLength(64);
    for (const n of out) expect(n.dur).toBeGreaterThan(230);
  });
  it('carries slurs, and the tongue parts the rest', () => {
    const out = run(line.slice(0, 8), { breath: 15 });
    expect(out[0].play!.from).toBeUndefined(); expect(out[1].play).toMatchObject({ art: 'legato', from: { pitch: 60 } });
    expect(out[4].play!.from).toBeUndefined(); expect(end(out[3])).toBeLessThan(out[4].tick); expect(end(out[0])).toBeGreaterThan(out[1].tick);
    expect(run(line.slice(0, 8), { slur: 0 }).every((n) => !n.play!.from)).toBe(true);
  });
  it('grows through long notes and tapers the last one', () => {
    const s = run([[0, 2 * BAR, 60]])[0].play!.swell!;
    expect(s[1][1]).toBeGreaterThan(s[0][1]); expect(s[2][1]).toBeLessThan(s[1][1]);
  });
  it('scoops only when asked, and comes to rest on the pitch', () => {
    expect(run(line).every((n) => !n.play!.bend)).toBe(true);
    const out = run(line, { scoop: 100 }), bent = out.filter((n) => n.play!.bend);
    expect(bent.length).toBeGreaterThan(0); expect(bent.length).toBeLessThan(32);
    for (const n of bent) { expect(n.play!.bend![0][1]).toBeLessThan(0); expect(n.play!.bend!.at(-1)![1]).toBe(0); expect(n.play!.from).toBeUndefined(); }
  });
});
it('lets brass fall off the end of a phrase, and a clarinet play without vibrato', () => {
  const out = play(written([[0, 480, 60, 0.8], [480, 480, 67, 0.8]]), { set: 'brass-all', style: { params: { fall: 100 } } });
  expect(out[0].play!.bend).toBeUndefined(); expect(out[1].play!.bend!.at(-1)![1]).toBe(-4);
  expect(play(written([[0, BAR, 60]]), { set: 'clarinet' })[0].play!.vibrato).toBeUndefined();
  expect(play(written([[0, BAR, 60]]), { set: 'woodwind-all' })[0].play!.vibrato).toBeDefined();
});

// ---------- drums ----------
type Hit = [step: number, voice: NonNullable<RenderedNote['drum']>, vel?: number];
const band = (bars: number, hits: Hit[]): RenderedNote[] => Array.from({ length: bars }, (_, b) => hits.map(([s, drum, vel = 0.8]): RenderedNote => ({ tick: b * BAR + s * S, dur: 60, pitch: 0, vel, channel: 'drums', instrument: 'drums', drum }))).flat();
const rock: Hit[] = [...[0, 2, 4, 6, 8, 10, 12, 14].map((s): Hit => [s, 'hat', s % 4 ? 0.78 : 1]), [0, 'kick', 1], [8, 'kick', 1], [4, 'snare', 1], [12, 'snare', 1]];
const mean = (l: readonly number[]) => l.reduce((a, x) => a + x, 0) / l.length;
describe('a drummer', () => {
  const kit = (notes: RenderedNote[], params = {}, set: string | undefined = 'drums-all') => play(notes, { set, style: { params } });
  it('plays the keys of a recorded kit, also without the human touch and without a performance', () => {
    const all = band(1, [[0, 'kick'], [1, 'snare'], [2, 'hat'], [3, 'open'], [4, 'ride'], [5, 'crash'], [8, 'tom']]), keys = [36, 38, 42, 46, 51, 49, 45];
    expect(kit(all).map((n) => n.pitch)).toEqual(keys);
    expect(play(all, { set: 'drums-all', human: false }).map((n) => n.pitch)).toEqual(keys);
    const bare = song(all, { set: 'drums-all' });
    delete bare.played!.performance;
    expect(performed(bare).notes.map((n) => n.pitch)).toEqual(keys);
    // The kit from before version 6 goes by names.
    expect(play(all).every((n) => n.pitch === 0)).toBe(true);
  });
  it('goes down the toms through a fill', () => {
    const toms = (hits: Hit[]) => kit(band(2, hits)).filter((n) => n.drum === 'tom').map((n) => n.pitch);
    expect(toms([[12, 'tom'], [13, 'snare'], [14, 'tom'], [15, 'snare']])).toEqual([48, 43, 48, 43]);
    expect(toms([[10, 'tom'], [11, 'tom'], [12, 'tom'], [13, 'tom'], [14, 'tom'], [15, 'tom']])).toEqual([48, 48, 45, 45, 43, 43, 48, 48, 45, 45, 43, 43]);
  });
  it('lays the snare back and keeps the hi-hat steadiest', () => {
    const out = kit(band(32, rock), { groove: 0 }), shifts = (k: Kind) => out.filter((n) => kindOf(n) === k).map((n) => n.play!.shift), wide = (l: number[]) => Math.sqrt(mean(l.map((x) => (x - mean(l)) ** 2)));
    expect(mean(shifts('snare')) - mean(shifts('hat'))).toBeGreaterThan(0.003);
    expect(wide(shifts('hat'))).toBeLessThan(wide(shifts('snare')));
    expect(Math.max(...shifts('hat').map(Math.abs))).toBeLessThan(0.012);
  });
  it('accents the hi-hat by its place, and lets bars differ', () => {
    const out = kit(band(16, rock)).filter((n) => n.drum === 'hat'), on = out.filter((n) => n.tick % Q === 0).map((n) => n.vel), off = out.filter((n) => n.tick % Q).map((n) => n.vel);
    expect(mean(off)).toBeLessThan(mean(on) * 0.75);
    expect(new Set(out.map((n) => n.vel.toFixed(4))).size).toBeGreaterThan(out.length * 0.9);
    const flat = Array.from({ length: 16 }, (_, s): Hit => [s, 'hat', 1]), even = kit(band(4, flat));
    expect(Math.max(...even.map((n) => n.vel)) - Math.min(...even.map((n) => n.vel))).toBeGreaterThan(0.25);
  });
  it('alternates fast strokes, and puts the cymbal in the right hand and the snare in the left', () => {
    const fast = kit(band(1, Array.from({ length: 16 }, (_, s): Hit => [s, 'hat'])));
    fast.forEach((n, i) => { if (i) expect(n.play!.stroke).not.toBe(fast[i - 1].play!.stroke); });
    const out = kit(band(2, rock));
    expect(out.filter((n) => n.drum === 'hat').every((n) => n.play!.stroke === 'down')).toBe(true);
    expect(out.filter((n) => n.drum === 'snare').every((n) => n.play!.stroke === 'up')).toBe(true);
    expect(out.filter((n) => n.drum === 'kick').every((n) => !n.play!.stroke)).toBe(true);
  });
  it('builds a fill', () => {
    const out = kit(band(4, [[8, 'tom', 0.75], [9, 'snare', 0.75], [10, 'tom', 0.75], [11, 'snare', 0.75], [12, 'tom', 0.75], [13, 'snare', 0.75], [14, 'tom', 0.75], [15, 'snare', 0.75]]));
    expect(mean(out.filter((n) => n.tick % BAR < 10 * S).map((n) => n.vel))).toBeLessThan(mean(out.filter((n) => n.tick % BAR >= 14 * S).map((n) => n.vel)) * 0.9);
  });
  it('adds nothing unless asked', () => { for (const set of ['drums-all', undefined]) expect(kit(band(4, rock), {}, set)).toHaveLength(48); });
  it('plays ghost notes quietly, where a hand is free, and in the swing of the song', () => {
    const notes = band(16, rock), out = play(notes, { set: 'drums-all', swing: 0.5, style: { params: { ghost: 100 } } }), extra = out.filter((n) => n.play!.art === 'ghost');
    expect(extra.length).toBeGreaterThan(24);
    for (const g of extra) {
      expect(g.pitch).toBe(38); expect(g.vel).toBeLessThan(0.35); expect((g.tick % 240) - S).toBe(40);
      expect(notes.some((n) => n.drum !== 'kick' && Math.abs(n.tick - g.tick) < 20 && n.drum !== 'hat')).toBe(false);
    }
    // Both hands are on a hi-hat in fast sixteenths.
    const busy = band(4, [...Array.from({ length: 16 }, (_, s): Hit => [s, 'hat']), [4, 'snare', 1], [12, 'snare', 1]]);
    expect(play(busy, { set: 'drums-all', bpm: 130, style: { params: { ghost: 100 } } })).toHaveLength(busy.length);
  });
  it('never has more than two hands, in any style', () => {
    for (const style of [...presetsFor('drums').map((x) => ({ preset: x.id })), { params: { ghost: 100, flam: 100 } }]) for (const notes of [band(8, rock), band(8, [[0, 'kick'], [4, 'snare', 1], [12, 'snare', 1], [2, 'hat'], [6, 'hat'], [14, 'tom'], [15, 'snare']])]) {
      const at = new Map<number, number>();
      for (const n of play(notes, { set: 'drums-all', style })) if (n.drum !== 'kick') at.set(n.tick, (at.get(n.tick) ?? 0) + 1);
      expect(Math.max(...at.values())).toBeLessThanOrEqual(2);
    }
  });
  it('flams with the other hand just before the stroke, and not under a hi-hat', () => {
    const open = band(4, [[4, 'snare', 1], [12, 'snare', 1]]), out = kit(open, { flam: 100 });
    expect(out.length).toBeGreaterThan(12);
    for (let t = 4 * S; t < 4 * BAR; t += 8 * S) {
      const [a, b] = out.filter((n) => n.tick === t).sort((x, y) => x.play!.shift - y.play!.shift);
      if (!b) continue;
      expect(a.vel).toBeLessThan(b.vel * 0.5); expect(b.play!.shift - a.play!.shift).toBeGreaterThan(0.013); expect(a.play!.stroke).not.toBe(b.play!.stroke); expect(a.play!.rr).not.toBe(b.play!.rr);
    }
    expect(kit(band(4, rock), { flam: 100 })).toHaveLength(48);
  });
  it('takes up brushes where they were recorded, and plays softly where not', () => {
    expect(kit(band(1, rock), { sticks: 1 }).filter((n) => n.drum !== 'kick').every((n) => n.play!.art === 'brush')).toBe(true);
    const soft = kit(band(1, rock), { sticks: 1 }, 'drums-plain').find((n) => n.drum === 'snare')!;
    expect(soft.play!.art).toBeUndefined(); expect(soft.play!.layer).toBeLessThan(0.6);
  });
  it('keeps pads of a machine tight', () => {
    const notes = written(beat), wide = (o: object) => Math.max(...play(notes, o).map((n) => Math.abs(n.play!.shift)));
    expect(wide({ patch: 'pads' })).toBeLessThan(0.006); expect(wide({ set: 'drums-all' })).toBeGreaterThan(0.007);
  });
  it('shapes rolls of a trap hi-hat both ways', () => {
    const roll: Line[] = Array.from({ length: 8 }, (_, i) => [i * 40, 20, 42, 0.8]), ends = (by: number) => { const o = play(written(roll), { patch: 'pads', style: { params: { roll: by, hats: 0 } } }); return o[0].vel / o[7].vel; };
    expect(ends(100)).toBeLessThan(0.55); expect(ends(-100)).toBeGreaterThan(1.8);
  });
  it('does not take a steady pattern for a roll or a fill, however fast or long it is', () => {
    const steady = (pitch: number, step: number, o: object) => {
      const out = play(written(Array.from({ length: (16 * BAR) / step }, (_, i) => [i * step, 30, pitch, 0.7] as const)), o), bar = (b: number) => mean(out.filter((n) => Math.floor(n.tick / BAR) === b).map((n) => n.vel));
      return (bar(0) + bar(1)) / (bar(14) + bar(15));
    };
    for (const x of [steady(70, S, { set: 'percussion-all', bpm: 140 }), steady(42, S, { set: 'drums-all', bpm: 140, style: { params: { roll: 100 } } }), steady(42, S / 2, { patch: 'pads', bpm: 70, style: { params: { roll: 100 } } }), steady(45, 240, { set: 'drums-all' })]) { expect(x).toBeGreaterThan(0.93); expect(x).toBeLessThan(1.07); }
    // A short roll in the middle of fast sixteenths is still one.
    const inside = play(written([...[0, 1, 2, 3].map((i): Line => [i * S, 30, 42, 0.8]), ...[0, 1, 2, 3, 4, 5].map((i): Line => [Q + i * 40, 20, 42, 0.8])]), { patch: 'pads', bpm: 140, style: { params: { roll: 100, hats: 0 } } });
    expect(inside.find((n) => n.tick === Q)!.vel).toBeLessThan(inside.at(-1)!.vel * 0.6); expect(inside[0].vel).toBeGreaterThan(inside.find((n) => n.tick === Q)!.vel * 1.4);
  });
  it('finds the beat in six eight', () => {
    const six = Array.from({ length: 24 }, (_, i): RenderedNote => ({ ...band(1, [[0, 'hat', 0.8]])[0], tick: i * 240 })), out = play(six, { set: 'drums-all', ts: { num: 6, den: 8 } });
    expect(mean(out.filter((n) => n.tick % 720 === 0).map((n) => n.vel))).toBeGreaterThan(mean(out.filter((n) => n.tick % 720).map((n) => n.vel)) * 1.1);
  });
});

// ---------- hands and machines ----------
describe('percussion', () => {
  it('goes back and forth, softer and a little later on the way back', () => {
    const out = play(written(Array.from({ length: 128 }, (_, i) => [i * 240, 60, 70, 0.7] as const)), { set: 'percussion-plain', style: { params: { sway: 0, accent: 0, groove: 0 } } });
    out.forEach((n, i) => expect(n.play!.stroke).toBe(i % 2 ? 'up' : 'down'));
    const of = (k: string, x: (n: PerformedNote) => number) => mean(out.filter((n) => n.play!.stroke === k).map(x));
    expect(of('up', (n) => n.vel)).toBeLessThan(of('down', (n) => n.vel) * 0.95); expect(of('up', (n) => n.play!.shift)).toBeGreaterThan(of('down', (n) => n.play!.shift) + 0.001);
  });
});
describe('a machine', () => {
  it('stays on the grid and keeps every length, unless it is let off', () => {
    for (const o of [{ set: 'electronic-all' }, { patch: 'synth' as const }]) {
      const notes = songOf('electronic'), out = play(notes, o), loose = play(notes, { ...o, style: { params: { loosen: 100 } } });
      expect(out.every((n) => n.play!.shift === 0)).toBe(true); expect(out.map((n) => n.dur)).toEqual([...notes].sort((a, b) => a.tick - b.tick).map((n) => n.dur));
      expect(loose.filter((n) => Math.abs(n.play!.shift) > 0.001).length).toBeGreaterThan(notes.length / 2);
    }
  });
  it('swings its off-beats like a sampler: each of them by the same', () => {
    const late = play(written(Array.from({ length: 32 }, (_, i) => [i * S, 60, 60] as const)), { patch: 'synth', style: { preset: 'electronic-mpc' } }).map((n) => n.play!.shift);
    late.forEach((x, i) => expect(x).toBeCloseTo(i % 2 ? 0.32 * 0.66 * 0.125 : 0, 6));
  });
});

it('plays ten tracks of eight minutes quickly', () => {
  const lines: Line[] = Array.from({ length: 1920 }, (_, i) => [i * 240, 240, 60 + ((i * 5) % 12), 0.5 + (i % 4) * 0.1]);
  const time = (i: number) => { const f = FAMILIES[i % 6], notes = written(f === 'drums' ? lines.map(([t, d, , v], k): Line => [t, d, [36, 42, 38, 42][k % 4], v]) : lines), a = song(notes, { set: `${f}-all`, bars: 8 }), t = performance.now(); performed(a); return performance.now() - t; };
  // The best of several goes is the work itself. The others also count what else the machine was doing.
  const ms = Array.from({ length: 10 }, (_, i) => Math.min(...Array.from({ length: 5 }, () => time(i)))).reduce((a, x) => a + x, 0);
  // Meant to be 150 ms. The limit leaves room for a busy machine, and still finds a loop inside a loop.
  expect(ms).toBeLessThan(1000);
});
