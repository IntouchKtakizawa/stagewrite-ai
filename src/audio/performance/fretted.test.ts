import { describe, expect, it } from 'vitest';
import { QUALITIES, type Quality } from '../../music/theory';
import { TempoMap } from '../../music/tempo';
import { COMMON_TIME, PPQ, type TimeSignature } from '../../music/timing';
import { newPerformance, type NoteTouch } from '../../state/performance';
import { newProject } from '../../state/project';
import { renderArrangement, type Arrangement, type RenderedNote } from '../arrange';
import { addInfo, infoOf } from '../library/catalogue';
import type { Family, LibraryInfo } from '../library/types';
import type { InstrumentId } from '../presets';
import { boardOf, GUITAR_TUNINGS } from './fretboard';
import { PATTERNS, STROKE_SHARE, strumTime } from './fretted';
import { performed, presetsFor, paramsFor, type PerformedNote } from './index';
import { EARLIEST } from './types';

type N = [tick: number, dur: number, pitch: number, vel?: number, touch?: NoteTouch];
interface How { instrument?: InstrumentId; bpm?: number; ts?: TimeSignature; human?: boolean; preset?: string; info?: boolean; seed?: number }
const fake = (family: Family): LibraryInfo => ({ ...infoOf('grand-salamander')!, id: `test-${family}`, family, articulations: ['sustain', 'mute', 'dead', 'legato', 'ghost'], strings: undefined });
/** Written notes of a track, as they are played. */
function play(list: N[], params: Record<string, number> = {}, o: How = {}): PerformedNote[] {
  const instrument = o.instrument ?? 'guitar-clean', ts = o.ts ?? COMMON_TIME, total = Math.max(...list.map((n) => n[0] + n[1])), family = instrument === 'bass' ? 'bass' : instrument === 'ukulele' ? 'ukulele' : 'guitar';
  const notes = list.map(([tick, dur, pitch, vel = 0.7, touch]): RenderedNote => ({ tick, dur, pitch, vel, channel: 't', instrument, ...(touch && { touch }) })).sort((a, b) => a.tick - b.tick);
  const before = JSON.stringify(notes), out = o.info ? addInfo(fake(family)) : null;
  const arr: Arrangement = {
    notes, segments: [{ sectionIndex: 0, sectionId: 's', pass: 0, start: 0, length: total }], chords: [], total, timeSig: ts, metres: [{ tick: 0, ts, bar: 0 }],
    ...(o.info && { patches: { t: { type: 'samples', set: `test-${family}`, name: '', params: {} } } }),
    played: { performance: { ...newPerformance(o.seed ?? 7), channels: { t: { params, ...(o.preset && { preset: o.preset }) } } }, tempo: new TempoMap(o.bpm ?? 110), swing: 0, pedals: {}, human: o.human ?? true },
  };
  try { return performed(arr).notes; } finally { out?.(); expect(JSON.stringify(notes)).toBe(before); }
}
/** The chords of the band. */
function band(qualities: [number, Quality][], comp: 'strum' | 'sustain' | 'arp' | 'offbeat', params: Record<string, number> = {}, instrument: InstrumentId = 'guitar-clean', human = true): PerformedNote[] {
  const p = newProject();
  const song = { ...p, tracks: [], sections: [{ ...p.sections[0], chords: qualities.map(([root, quality], i) => ({ id: `c${i}`, root, quality, beats: 4 })), bars: qualities.length, repeat: 2 }], performance: { ...newPerformance(7), channels: { chords: { params, set: 'old' } } }, playback: { ...p.playback, comp, instrument: instrument as never, humanize: human, swing: 0 } };
  return performed(renderArrangement(song)).notes.filter((n) => n.channel === 'chords');
}
const at = (notes: readonly PerformedNote[], tick: number) => notes.filter((n) => n.tick === tick && !n.play?.noise);
const byTime = (notes: readonly PerformedNote[]) => [...notes].sort((a, b) => a.play!.shift - b.play!.shift);
const spread = (notes: readonly PerformedNote[]) => { const t = notes.map((n) => n.play!.shift); return Math.max(...t) - Math.min(...t); };
const E = [40, 47, 52, 56, 59, 64], chordAt = (tick: number, dur = 220, vel = 0.7, touch?: NoteTouch): N[] => E.map((p) => [tick, dur, p, vel, touch]);
const pitches = (notes: readonly PerformedNote[]) => notes.map((n) => n.pitch).sort((a, b) => a - b);

describe('strumming', () => {
  const two = play([...chordAt(0), ...chordAt(240)]), down = at(two, 0), up = at(two, 240);
  it('goes down from the lowest string and up from the highest', () => {
    expect(byTime(down).map((n) => n.play!.string)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(byTime(up).map((n) => n.play!.string)).toEqual([5, 4, 3, 2, 1, 0]);
    expect([down[0].play!.stroke, up[0].play!.stroke]).toEqual(['down', 'up']);
  });
  it('gathers speed, and takes some tens of milliseconds', () => {
    const t = byTime(down).map((n) => n.play!.shift), gaps = t.slice(1).map((x, i) => x - t[i]);
    expect(gaps[0]).toBeGreaterThan(gaps.at(-1)!);
    expect(spread(down)).toBeGreaterThan(0.012); expect(spread(down)).toBeLessThan(0.05);
  });
  it('is softer upwards, most of all on the low strings', () => {
    const v = (l: PerformedNote[], s: number) => l.find((n) => n.play!.string === s)!.vel;
    expect(v(up, 0)).toBeLessThan(v(up, 5) * 0.8); expect(v(up, 0)).toBeLessThan(v(down, 0) * 0.8);
  });
  it('is faster when it is harder, and slower in a soft ballad', () => {
    expect(spread(at(play(chordAt(0, 900, 1)), 0))).toBeLessThan(spread(at(play(chordAt(0, 900, 0.4)), 0)));
    expect(strumTime(30, 0.4, 1, 60, false)).toBeGreaterThan(strumTime(30, 0.4, 1, 120, false) * 1.2);
  });
  it('never takes longer than the time to the next stroke allows', () => {
    const list = Array.from({ length: 16 }, (_, i) => chordAt(i * 120, 110)).flat(), notes = play(list, { strum: 120 }, { bpm: 180 });
    for (let i = 0; i < 15; i++) expect(spread(at(notes, i * 120))).toBeLessThanOrEqual(new TempoMap(180).between(0, 120) * STROKE_SHARE + 1e-9);
  });
  it('does what is written about the stroke', () => { expect(byTime(at(play(chordAt(0, 220, 0.7, { stroke: 'up' })), 0))[0].play!.string).toBe(5); });
  it('strikes eighths down in a bar with sixteenths, and triplets down, up, down', () => {
    const dir = (ticks: number[], ts?: TimeSignature) => { const n = play(ticks.flatMap((t) => chordAt(t, 80)), {}, { ts }); return ticks.map((t) => at(n, t)[0].play!.stroke![0]).join(''); };
    expect(dir([0, 240, 480, 720])).toBe('dudu');
    expect(dir([0, 120, 240, 360, 480, 720])).toBe('dududd');
    expect(dir([0, 160, 320, 480])).toBe('dudd');
    expect(dir([0, 480, 720, 1200], { num: 6, den: 8 })).toBe('dudu');
  });
  it('meets the strings of a ukulele in the order they lie, with the high G first', () => {
    const n = at(play([[0, 200, 60], [0, 200, 64], [0, 200, 67], [0, 200, 72]], {}, { instrument: 'ukulele' }), 0);
    expect(byTime(n).map((x) => x.pitch)).toEqual([67, 60, 64, 72]);
    expect(byTime(n).map((x) => x.play!.string)).toEqual([2, 0, 1, 3]);
  });
});

describe('as it is written', () => {
  const list: N[] = [...chordAt(0, 470), ...chordAt(480, 470), [960, 230, 64], [1080, 300, 66], [1200, 700, 67]];
  it.each(['guitar-clean', 'ukulele', 'bass'] as const)('time, strength and length stay with no human touch: %s', (instrument) => {
    for (const o of [{ human: false }, { preset: 'quantized' }]) {
      const out = play(list, {}, { instrument, ...o });
      expect(out.map((n) => [n.tick, n.dur, n.pitch, n.vel]).sort()).toEqual(list.map(([a, b, c, d = 0.7]) => [a, b, c, d]).sort());
      expect(out.every((n) => n.play!.shift === 0 && !n.play!.from && !n.play!.bend)).toBe(true);
    }
  });
  it.each(['guitar-clean', 'ukulele', 'bass'] as const)('no written note is ever lost, in any style: %s', (instrument) => {
    const wild: N[] = [...list, ...[24, 30, 33, 41, 42, 43, 48, 90, 100].map((p): N => [1920, 900, p]), ...Array.from({ length: 24 }, (_, i): N => [2880 + i * 120, 400, 40 + ((i * 7) % 40)]), ...chordAt(5760, 1900)];
    const family = instrument === 'bass' ? 'bass' : instrument === 'ukulele' ? 'ukulele' : 'guitar';
    for (const { id } of presetsFor(family)) for (const info of [false, true]) {
      const notes = play(wild, {}, { instrument, preset: id, info });
      for (const [tick, dur, pitch] of wild) expect(notes.some((n) => n.pitch === pitch && n.tick >= tick && n.tick < tick + dur && !n.play!.noise && n.vel > 0.02), `${id} ${tick} ${pitch}`).toBe(true);
      expect(notes.every((n) => n.dur > 0 && n.vel > 0 && n.vel <= 1 && n.play!.shift >= -EARLIEST - 1e-9 && Number.isFinite(n.play!.shift))).toBe(true);
    }
  });
  it('plays the same every time, and otherwise with another seed', () => {
    for (const id of ['neosoul', 'lead', 'fingerstyle']) { expect(play(list, {}, { preset: id })).toEqual(play(list, {}, { preset: id })); expect(play(list, {}, { preset: id, seed: 8 })).not.toEqual(play(list, {}, { preset: id })); }
  });
  it('keeps the string that is written', () => { const [n] = play([[0, 400, 59, 0.7, { string: 3 }]]); expect([n.play!.string, n.play!.fret]).toEqual([3, 4]); });
});

describe('strings', () => {
  const sec = new TempoMap(110);
  it('sound one note at a time', () => {
    const list: N[] = Array.from({ length: 40 }, (_, i) => [i * 240, 260, 52 + [0, 3, 7, 10, 12, 8, 5, 2][i % 8]]);
    for (const preset of ['natural', 'lead', 'muted']) {
      const last = new Map<number, number>();
      for (const n of play([...list, ...chordAt(9600, 500), ...chordAt(10080, 500)], {}, { preset }).sort((a, b) => a.tick + a.play!.shift * 880 - b.tick - b.play!.shift * 880)) {
        const t = sec.seconds(n.tick) + n.play!.shift, s = n.play!.string!;
        expect(last.get(s) ?? -1).toBeLessThanOrEqual(t + 0.003); last.set(s, t + sec.between(n.tick, n.tick + n.dur));
      }
    }
  });
  it('do not stop a long note for a melody over it', () => {
    const notes = play([[0, 3800, 45], [0, 480, 64], [480, 480, 66], [960, 480, 67], [1440, 480, 57]]), low = notes.find((n) => n.pitch === 45)!;
    expect(low.dur).toBeGreaterThan(3200); expect(notes.filter((n) => n !== low).every((n) => n.play!.string !== low.play!.string)).toBe(true);
  });
  it('are let go one by one when a chord of the band changes, and a string both chords share rings on', () => {
    const notes = band([[9, 'm'], [0, '']], 'sustain'), a = at(notes, 0), c = at(notes, 1920);
    expect(new Set(a.map((n) => n.dur)).size).toBeGreaterThan(1);
    expect(a.every((n) => n.tick + n.dur <= 1920 + 60)).toBe(true);
    // A minor and C share the open E, and the fingers on D and B.
    const shared = a.filter((n) => c.some((m) => m.play!.string === n.play!.string && m.play!.fret === n.play!.fret)), moved = a.filter((n) => !shared.includes(n) && c.some((m) => m.play!.string === n.play!.string));
    expect(shared.length).toBeGreaterThan(1); expect(moved.length).toBeGreaterThan(0);
    const silence = (n: PerformedNote) => { const m = c.find((x) => x.play!.string === n.play!.string)!; return 1920 + m.play!.shift * 960 - (n.tick + n.dur + n.play!.shift * 960); };
    for (const s of shared) for (const m of moved) expect(silence(s)).toBeLessThan(silence(m));
  });
});

describe('chords of the band', () => {
  const guitar = boardOf(GUITAR_TUNINGS[0].strings);
  it('are held on the neck for every kind of chord', () => {
    for (const q of Object.keys(QUALITIES) as Quality[]) for (const n of band([[3, q], [8, q]], 'strum')) expect(guitar.open[n.play!.string!] + n.play!.fret!).toBe(n.pitch);
  });
  it('have full strokes down and thin ones up', () => {
    const notes = band([[4, 'm']], 'strum');
    expect(at(notes, 0)).toHaveLength(6); expect(at(notes, 720)).toHaveLength(4);
    expect(at(notes, 720).every((n) => n.play!.stroke === 'up' && n.play!.string! >= 2)).toBe(true);
  });
  it('are played alike every time a section comes round', () => {
    const notes = band([[9, 'm'], [5, 'maj7'], [0, ''], [7, '7']], 'sustain'), half = 4 * 1920, shape = (from: number) => notes.filter((n) => n.tick >= from && n.tick < from + half).map((n) => `${n.tick - from}:${n.play!.string}:${n.play!.fret}`).sort();
    expect(shape(0)).toEqual(shape(half));
  });
  it('are put on other frets by a capo, a tuning and a kind of shape', () => {
    const at0 = (p: Record<string, number>) => pitches(at(band([[2, '']], 'sustain', p), 0));
    expect(at0({ tuning: 1 })[0]).toBe(38); expect(at0({ voicing: 3 }).length).toBeLessThanOrEqual(3);
    expect(at0({ capo: 2 })[0] % 12).toBe(2); expect(at0({ capo: 2 })).not.toEqual(at0({}));
    expect(at0({ voicing: 2 })).toHaveLength(4);
  });
  it('have no stroke when they are quantized', () => { expect(band([[4, 'm']], 'strum', { human: 0 }).every((n) => n.play!.shift === 0)).toBe(true); });
  it('keep the way of an arpeggio', () => {
    const notes = band([[0, '']], 'arp').slice(0, 5); // C E G C E upwards
    expect(notes.map((n) => n.pitch)).toEqual([48, 52, 55, 60, 64]);
  });
});

describe('picking patterns', () => {
  it('pick every string of a held chord only when they are asked for', () => {
    expect(play(chordAt(0, 1900))).toHaveLength(6);
    PATTERNS.forEach(({ name }, i) => {
      const notes = play(chordAt(0, 1900), { pattern: i + 1 });
      expect(new Set(notes.map((n) => n.pitch)), name).toEqual(new Set(E));
      expect(notes.length, name).toBeGreaterThan(7);
      expect(notes.find((n) => n.tick === 0 && n.pitch === 40), name).toBeTruthy();
      expect(notes.every((n) => n.tick + n.dur <= 1900 * 1.1), name).toBe(true);
    });
  });
  it('begin again in every bar, in any metre, for the band as well', () => {
    for (const ts of [{ num: 3, den: 4 }, { num: 6, den: 8 }, { num: 7, den: 8 }, { num: 5, den: 4 }] as TimeSignature[]) {
      const bar = (ts.num * 4 * PPQ) / ts.den, notes = play(chordAt(0, bar * 2 - 10), { pattern: 1, human: 0 }, { ts });
      expect(notes.some((n) => n.tick === bar && n.pitch === 40)).toBe(true);
    }
    const notes = band([[4, 'm'], [9, 'm']], 'strum', { pattern: 2 });
    expect(Math.max(...notes.map((n) => notes.filter((m) => m.tick === n.tick).length))).toBeLessThanOrEqual(2);
    expect(Math.min(...at(notes, 1920).map((n) => n.pitch))).toBe(45);
  });
  it('leave a melody and short chords alone', () => { expect(pitches(play([[0, 200, 60], [0, 200, 64], [0, 200, 67], [240, 500, 72]], { pattern: 1 }))).toEqual([60, 64, 67, 72]); });
});

describe('the left hand', () => {
  const run: N[] = Array.from({ length: 32 }, (_, i) => [i * 120, 118, [60, 62, 64, 65][i % 4]]);
  it('slurs fast close notes on one string, without striking them', () => {
    const slurred = play(run, { articulation: 200 }).filter((n) => n.play!.from);
    expect(slurred.length).toBeGreaterThan(4); expect(slurred.every((n) => n.play!.from!.glide === 0 && !n.play!.stroke)).toBe(true);
    expect(play(run, { articulation: 0 }).some((n) => n.play!.from)).toBe(false);
    expect(play(run.map(([t, d, p]) => [t * 4, d * 4, p])).some((n) => n.play!.from)).toBe(false);
  });
  it('joins what is written to be joined, at any human touch', () => { expect(play([[0, 480, 60], [480, 480, 62, 0.7, { art: 'legato' }]], {}, { human: false })[1].play!.from).toEqual({ pitch: 60, glide: 0 }); });
  it('picks the other notes down and up', () => { expect(play(run, { articulation: 0 }).slice(0, 4).map((n) => n.play!.stroke)).toEqual(['down', 'up', 'down', 'up']); });
  it('bends, slides and shakes long notes only when it is asked to, and always arrives at the written pitch', () => {
    const slow: N[] = Array.from({ length: 40 }, (_, i) => [i * 480, 478, [64, 66, 69, 71, 69, 74, 76, 71][i % 8]]), plain = play(slow), lead = play(slow, { lead: 100 });
    expect(plain.some((n) => n.play!.bend || n.play!.vibrato || n.play!.from)).toBe(false);
    expect(lead.some((n) => n.play!.vibrato)).toBe(true); expect(lead.some((n) => n.play!.bend)).toBe(true); expect(lead.some((n) => n.play!.from?.glide)).toBe(true);
    expect(lead.every((n) => !n.play!.bend || n.play!.bend.at(-1)![1] === 0)).toBe(true);
    expect(lead.map((n) => n.pitch)).toEqual(slow.map((n) => n[2]));
  });
  it('squeaks only where there are recordings', () => {
    const far: N[] = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [41, 48, 53, 57, 60, 65].map((p): N => [i * 960, 950, p + (i % 2) * 5]));
    expect(play(far, { noise: 100 }).some((n) => n.play!.noise)).toBe(false);
    const noises = play(far, { noise: 100 }, { info: true }).filter((n) => n.play!.noise);
    expect(noises.length).toBeGreaterThan(0); expect(noises.every((n) => n.vel < 0.5)).toBe(true);
    expect(play(far, { noise: 0 }, { info: true }).some((n) => n.play!.noise)).toBe(false);
  });
});

describe('damping', () => {
  it('shortens notes, and asks for muted recordings only where there are some', () => {
    const list = Array.from({ length: 8 }, (_, i): N => [i * 240, 230, 45]), sum = (l: PerformedNote[]) => l.reduce((a, n) => a + n.dur, 0);
    const none = play(list, { mute: 100 }), some = play(list, { mute: 100 }, { info: true });
    expect(none.every((n) => n.play!.art === undefined)).toBe(true); expect(some.every((n) => n.play!.art === 'mute')).toBe(true);
    expect(sum(none)).toBeLessThan(sum(play(list)) * 0.6);
    const half = play(list, { mute: 50 }, { info: true }); expect(half[0].play!.art).toBeUndefined(); expect(half[1].play!.art).toBe('mute');
  });
  it('puts quiet dead strokes between the strokes, never over a written chord', () => {
    const notes = band([[4, 'm'], [9, 'm']], 'strum', { dead: 100 }), plain = band([[4, 'm'], [9, 'm']], 'strum');
    expect(notes.length).toBeGreaterThan(plain.length);
    const ticks = new Set(plain.map((n) => n.tick)), dead = notes.filter((n) => !ticks.has(n.tick));
    expect(dead.every((n) => n.vel < 0.35 && n.dur < 60)).toBe(true);
    expect(play([...chordAt(0, 1900), ...chordAt(1920, 900)], { dead: 100 })).toHaveLength(12);
  });
});

describe('bass', () => {
  const line: N[] = Array.from({ length: 64 }, (_, i) => [i * 240, 240, [28, 28, 35, 40, 33, 33, 40, 45][i % 8], 0.8]), bass = { instrument: 'bass' as const };
  it('plays one note at a time and leaves room between them', () => {
    const t = new TempoMap(110), gaps = (p: Record<string, number>) => { const n = play(line, p, bass); return n.slice(1).map((x, i) => t.seconds(x.tick) + x.play!.shift - t.seconds(n[i].tick + n[i].dur) - n[i].play!.shift); };
    expect(Math.min(...gaps({}))).toBeGreaterThan(-0.002);
    const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length; expect(mean(gaps({ gap: 90 }))).toBeGreaterThan(mean(gaps({ gap: 0 })) + 0.03);
  });
  it('holds on to strong beats', () => {
    const stray = (lock: number) => play(line, { lock }, bass).filter((n) => n.tick % 1920 === 0).reduce((a, n) => a + Math.abs(n.play!.shift), 0);
    expect(stray(100)).toBeLessThan(stray(0) * 0.4);
  });
  it('adds ghost notes and slides only when it is asked to', () => {
    const gaps: N[] = Array.from({ length: 32 }, (_, i) => [i * 480, 450, 33 + (i % 3) * 2, 0.8]);
    expect(play(gaps, {}, bass)).toHaveLength(32); expect(play(gaps, {}, bass).some((n) => n.play!.bend || n.play!.from)).toBe(false);
    const ghosts = play(gaps, { ghost: 100 }, { ...bass, info: true }).filter((n) => n.tick % 480 && !n.play!.noise); expect(ghosts.length).toBeGreaterThan(8);
    expect(ghosts.every((n) => n.vel < 0.35 && n.play!.art === 'ghost')).toBe(true);
    expect(play(gaps, { slide: 100 }, bass).some((n) => n.play!.bend || n.play!.from?.glide)).toBe(true);
  });
  it('goes up the neck when it is told, and plucks as it is told', () => {
    const mean = (position: number) => play(line, { position }, bass).reduce((a, n) => a + (n.play!.fret ?? 0), 0); expect(mean(2)).toBeGreaterThan(mean(0));
    const strokesOf = (technique: number) => new Set(play(line, { technique, articulation: 0 }, bass).map((n) => n.play!.stroke));
    expect([...strokesOf(0)]).toEqual([undefined]); expect(strokesOf(1)).toEqual(new Set(['down', 'up'])); expect([...strokesOf(2)]).toEqual(['down']);
    expect(play(line, { technique: 3 }, bass).every((n) => n.play!.layer! < n.vel)).toBe(true);
  });
});

it('styles name parameters that exist, and have ids of their own', () => {
  for (const f of ['guitar', 'ukulele', 'bass'] as const) {
    const ids = presetsFor(f).map((x) => x.id), known = new Map(paramsFor(f).map((x) => [x.id, x]));
    expect(new Set(ids).size).toBe(ids.length); expect(known.size).toBe(paramsFor(f).length);
    for (const x of presetsFor(f)) for (const [k, v] of Object.entries(x.params)) { const d = known.get(k); expect(d, `${x.id} ${k}`).toBeTruthy(); expect(v).toBeGreaterThanOrEqual(d!.min); expect(v).toBeLessThanOrEqual(d!.max); }
  }
});
it('is quick enough for a long song', () => {
  const list: N[] = Array.from({ length: 4000 }, (_, i) => [i * 120, 110, 45 + ((i * 5) % 30)]), chords = Array.from({ length: 1500 }, (_, i) => chordAt(i * 240, 230)).flat();
  play(list.slice(0, 200)); const t = performance.now(); play(list, { lead: 50 }); play(chords, { dead: 30 }); const ms = performance.now() - t;
  expect(ms).toBeLessThan(1500);
});

it('stops picking in a part of hours, and plays its chords as they are written', () => {
  const chord = [40, 47, 52, 56, 59, 64], bars = 64, out = play(Array.from({ length: 40 }, (_, k) => chord.map((p): N => [k * bars * 1920, bars * 1920, p])).flat(), { pattern: 5 });
  expect(out.length).toBeGreaterThan(8_000);
  expect(out.length).toBeLessThan(25_000);
  expect(out.filter((n) => n.tick > 39 * bars * 1920 - 500)).toHaveLength(6);
});
