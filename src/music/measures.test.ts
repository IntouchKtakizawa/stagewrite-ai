import { describe, expect, it } from 'vitest';
import type { NoteEvent } from './notes';
import { barTicks, PPQ, TIME_SIGNATURES, type TimeSignature } from './timing';
import { baseTicks, displayNotes, notatePart, pulseGroups, sectionBars, type StaffBar, type VoiceLine } from './measures';

const C44: TimeSignature = { num: 4, den: 4 };
let serial = 0;
const n = (pitch: number, start: number, dur: number): NoteEvent => ({ id: `n${serial++}`, pitch, start, dur, vel: 90 });
const write = (notes: NoteEvent[], ts = C44, length = barTicks(ts)) => notatePart(notes, { length, timeSig: ts, fifths: 0, mode: 'major', chords: [] });
/** "4. r8 (8 8 8)~": value, dots, r for rest, t inside a tuplet, ~ when tied on. */
const text = (v: VoiceLine) => v.items.map((i) => (i.full ? 'full' : `${i.heads.length ? '' : 'r'}${i.base}${'.'.repeat(i.dots)}${i.tuplet === undefined ? '' : 't'}${i.heads.some((h) => h.tieOut) ? '~' : ''}`)).join(' ');
const first = (notes: NoteEvent[], ts = C44, length = barTicks(ts)) => text(write(notes, ts, length)[0].voices[0]);
const E8 = 240, S16 = 120;

describe('note values in simple time', () => {
  it('writes plain values, dots and rests', () => {
    expect(first([])).toBe('full');
    expect(first([n(60, 0, 1920)])).toBe('1');
    expect(first([n(60, 0, 1440)])).toBe('2. r4');
    expect(first([n(60, 480, 1440)])).toBe('r4 2.');
    expect(first([n(60, 0, 480)])).toBe('4 r4 r2');
    expect(first([n(60, 0, 720), n(62, 720, 240)])).toBe('4. 8 r2');
    expect(first([n(60, 1440, 480)])).toBe('r2 r4 4');
    expect(first([n(60, 0, 360), n(62, 360, 120)])).toBe('8. 16 r4 r2');
  });

  it('keeps ordinary syncopations and ties the rest over the beat', () => {
    expect(first([n(60, 0, E8), n(62, E8, 480), n(64, 720, E8)])).toBe('8 4 8 r2');
    expect(first([n(60, 0, 480), n(62, 480, 960), n(64, 1440, 480)])).toBe('4 2 4');
    expect(first([n(60, 720, 480)])).toBe('r4 r8 8~ 8 r8 r4');
    expect(first([n(60, 360, 240)])).toBe('r8 r16 16~ 16 r16 r8 r2');
    expect(first([n(60, 480, 720)])).toBe('r4 4~ 8 r8 r4');
    expect(first([n(60, 0, 1200)])).toBe('2~ 8 r8 r4');
  });

  it('ties across barlines and across several bars', () => {
    const bars = write([n(60, 1440, 480 + 1920 + 480)], C44, 1920 * 3);
    expect(bars.map((b) => text(b.voices[0]))).toEqual(['r2 r4 4~', '1~', '4 r4 r2']);
    expect(bars[2].voices[0].items[0].heads[0]).toMatchObject({ tieIn: true, tieOut: false });
    expect(bars[1].voices[0].items[0].heads[0]).toMatchObject({ tieIn: true, tieOut: true });
  });

  it('has no half rests in three-four', () => {
    const ts: TimeSignature = { num: 3, den: 4 };
    expect(first([n(60, 0, 480)], ts)).toBe('4 r4 r4');
    expect(first([n(60, 480, 960)], ts)).toBe('r4 2');
    expect(first([n(60, 0, 1440)], ts)).toBe('2.');
  });

  it('groups five-four as three and two', () => {
    const ts: TimeSignature = { num: 5, den: 4 };
    expect(first([n(60, 0, 2400)], ts)).toBe('2.~ 2');
    expect(first([n(60, 960, 960)], ts)).toBe('r4 r4 4~ 4 r4');
  });
});

describe('compound and irregular time', () => {
  it('shows the dotted beats of six-eight', () => {
    const ts: TimeSignature = { num: 6, den: 8 };
    expect(first([n(60, 0, 1440)], ts)).toBe('2.');
    expect(first([n(60, 0, 720)], ts)).toBe('4. r4.');
    expect(first([n(60, 0, 480), n(62, 480, 240), n(64, 720, 720)], ts)).toBe('4 8 4.');
    expect(first([n(60, 480, 480)], ts)).toBe('r4 8~ 8 r8 r8');
    expect(first([n(60, 0, 960)], ts)).toBe('4.~ 8 r8 r8');
  });

  it('beams seven-eight as two, two and three', () => {
    expect(pulseGroups(7)).toEqual([2, 2, 3]);
    const ts: TimeSignature = { num: 7, den: 8 };
    const v = write(Array.from({ length: 7 }, (_, i) => n(60 + i, i * E8, E8)), ts)[0].voices[0];
    expect(v.beams.map((b) => b.items.length)).toEqual([2, 2, 3]);
    expect(first([n(60, 0, 7 * E8)], ts)).toBe('2~ 4.');
  });

  it('gives every metre groups that add up', () => {
    for (let num = 1; num <= 16; num++) expect(pulseGroups(num).reduce((a, b) => a + b, 0)).toBe(num);
  });
});

describe('beams', () => {
  const eighths = (count: number) => Array.from({ length: count }, (_, i) => n(60, i * E8, E8));
  const sizes = (notes: NoteEvent[], ts = C44) => write(notes, ts)[0].voices[0].beams.map((b) => b.items.length);
  it('joins plain eighths by half bars and sixteenths by beats', () => {
    expect(sizes(eighths(8))).toEqual([4, 4]);
    expect(sizes(eighths(6), { num: 3, den: 4 })).toEqual([6]);
    expect(sizes(Array.from({ length: 16 }, (_, i) => n(60, i * S16, S16)))).toEqual([4, 4, 4, 4]);
    expect(sizes([...Array.from({ length: 4 }, (_, i) => n(60, i * S16, S16)), n(60, 480, 240), n(60, 720, 240)])).toEqual([4, 2]);
    expect(sizes(eighths(6), { num: 6, den: 8 })).toEqual([3, 3]);
  });
  it('breaks at rests and longer notes', () => {
    expect(sizes([n(60, 0, 240), n(60, 480, 240), n(60, 720, 240)])).toEqual([2]);
  });
});

describe('tuplets', () => {
  it('writes eighth triplets with one bracket per beat', () => {
    const v = write([0, 160, 320].map((t) => n(60, t, 160)))[0].voices[0];
    expect(text(v)).toBe('8t 8t 8t r4 r2');
    expect(v.tuplets).toEqual([{ start: 0, end: 480, actual: 3, normal: 2, base: 8, first: 0, last: 2 }]);
  });
  it('writes swung pairs, sixteenth triplets and quarter triplets', () => {
    expect(first([n(60, 0, 320), n(62, 320, 160)])).toBe('4t 8t r4 r2');
    expect(first([0, 80, 160].map((t) => n(60, t, 80)).concat(n(62, 240, 240)))).toBe('16t 16t 16t 8 r4 r2');
    const v = write([0, 320, 640].map((t) => n(60, t, 320)))[0].voices[0];
    expect(text(v)).toBe('4t 4t 4t r2');
    expect(v.tuplets).toMatchObject([{ start: 0, end: 960, base: 4 }]);
  });
  it('ties a note that sounds on past the triplet', () => {
    expect(first([n(60, 0, 160), n(62, 160, 800)])).toBe('8t 4t~ 4 r2');
  });
});

describe('names', () => {
  it('keeps one name for a pitch through a bar', () => {
    const [bar] = write([66, 66, 65, 66].map((p, i) => n(p, i * 480, 480)));
    expect(new Set(bar.voices[0].items.flatMap((i) => i.heads).filter((h) => h.pitch === 66).map((h) => h.spelled.letter)).size).toBe(1);
  });
});

describe('unquantised input', () => {
  it('reads a loosely played line as plain notes', () => {
    expect(first([n(60, 11, 200), n(62, 251, 190), n(64, 470, 420), n(65, 975, 930)])).toBe('8 8 4 2');
    expect(first([n(60, 4, 150), n(62, 171, 130), n(64, 312, 150), n(65, 488, 440)])).toBe('8t 8t 8t 4 r2');
  });
  it('does not change or lose the stored notes', () => {
    const notes = [n(60, 11, 200), n(62, 251, 190)];
    const copy = structuredClone(notes);
    expect(displayNotes(notes, 1920, C44).map((d) => d.id)).toEqual(notes.map((x) => x.id));
    expect(notes).toEqual(copy);
  });
});

describe('voices', () => {
  it('writes chords in one voice', () => {
    const [bar] = write([60, 64, 67].map((p) => n(p, 0, 1920)));
    expect(bar.voices).toHaveLength(1);
    expect(bar.voices[0].items[0].heads.map((h) => h.pitch)).toEqual([60, 64, 67]);
  });
  it('separates a melody from the note held below it', () => {
    const [bar] = write([n(48, 0, 1920), ...[72, 74, 76, 77].map((p, i) => n(p, i * 480, 480))]);
    expect(bar.voices.map(text)).toEqual(['4 4 4 4', '1']);
    expect(bar.voices[1].items[0].heads[0].pitch).toBe(48);
  });
  it('hides rests around the second voice only', () => {
    const [bar] = write([n(76, 0, 1920), n(60, 480, 480), n(62, 960, 240)]);
    expect(bar.voices[1].items.map((i) => !!i.hidden)).toEqual([true, false, false, true, true]);
  });
});

describe('accidentals', () => {
  const d7 = [{ id: 'c', root: 2, quality: '7' as const, beats: 8 }];
  const shown = (notes: NoteEvent[], length = 3840) => notatePart(notes, { length, timeSig: C44, fifths: 0, mode: 'major', chords: d7 }).map((b) => b.voices[0].items.flatMap((i) => i.heads.map((h) => h.showAcc)));
  it('holds for the bar and is cancelled when needed', () => {
    expect(shown([n(66, 0, 480), n(66, 480, 480), n(65, 960, 480), n(66, 1440, 480), n(66, 1920, 480)])).toEqual([[true, false, true, true], [true]]);
  });
  it('is not repeated on a tied note, but is on the next one', () => {
    expect(shown([n(66, 960, 1440), n(66, 2400, 480)])).toEqual([[true], [false, true]]);
  });
});

// ---------- properties, over many random parts ----------

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const everyTs: TimeSignature[] = [...TIME_SIGNATURES, { num: 7, den: 4 }, { num: 8, den: 8 }, { num: 11, den: 8 }, { num: 7, den: 16 }, { num: 6, den: 16 }, { num: 3, den: 2 }];

function check(bars: StaffBar[], notes: NoteEvent[], ts: TimeSignature, length: number): string[] {
  const problems: string[] = [];
  const frame = sectionBars(length, ts);
  const sounding = new Map<string, number>();
  bars.forEach((bar, b) => {
    if (bar.voices.length < 1 || bar.voices.length > 2) problems.push(`bar ${b}: ${bar.voices.length} voices`);
    for (const v of bar.voices) {
      let at = 0;
      for (const it of v.items) {
        if (it.start !== at) problems.push(`bar ${b}: gap at ${at}, item at ${it.start}`);
        at += it.ticks;
        const ratio = it.tuplet === undefined ? 1 : v.tuplets[it.tuplet].normal / v.tuplets[it.tuplet].actual;
        if (!it.full && baseTicks(it.base, it.dots) * ratio !== it.ticks) problems.push(`bar ${b}: ${it.base}${'.'.repeat(it.dots)} is not ${it.ticks}`);
        for (const h of it.heads) for (const id of h.ids) sounding.set(id, (sounding.get(id) ?? 0) + it.ticks);
      }
      if (at !== frame[b].ticks) problems.push(`bar ${b}: voice adds up to ${at}, not ${frame[b].ticks}`);
      for (const t of v.tuplets) {
        const inside = v.items.slice(t.first, t.last + 1);
        if (inside.reduce((a, i) => a + i.ticks, 0) !== t.end - t.start) problems.push(`bar ${b}: tuplet is not full`);
      }
    }
  });
  const written = new Map(displayNotes(notes, length, ts).map((d) => [d.id, d]));
  for (const x of notes) {
    const d = written.get(x.id);
    if (!d) { problems.push(`${x.id} is missing`); continue; }
    if (sounding.get(x.id) !== d.end - d.start) problems.push(`${x.id} sounds ${sounding.get(x.id)}, not ${d.end - d.start}`);
  }
  return problems;
}

describe('every part, in every metre', () => {
  it.each([['on a grid', true], ['played freely', false]])('fills each bar exactly and keeps every note, %s', (_, gridded) => {
    const rand = rng(gridded ? 7 : 11);
    for (let round = 0; round < 360; round++) {
      const ts = everyTs[round % everyTs.length];
      const bar = barTicks(ts);
      const length = round % 4 === 3 ? bar * 2 + (bar > 480 ? 240 : 0) : bar * 3;
      const grid = [480, 240, 120, 60, 160, 80, 320][Math.floor(rand() * 7)];
      const notes = Array.from({ length: 1 + Math.floor(rand() * 14) }, () => {
        const start = Math.floor(rand() * length), dur = 30 + Math.floor(rand() * PPQ * 3);
        return gridded ? n(48 + Math.floor(rand() * 30), Math.floor(start / grid) * grid, Math.max(1, Math.round(dur / grid)) * grid) : n(48 + Math.floor(rand() * 30), start, dur);
      });
      expect(check(write(notes, ts, length), notes, ts, length), `round ${round}, ${ts.num}/${ts.den}, grid ${grid}`).toEqual([]);
    }
  }, 60_000);

  it('writes notes on a straight or triplet grid exactly where they are', () => {
    const rand = rng(3);
    for (let round = 0; round < 200; round++) {
      const grid = [480, 240, 120, 60, 160, 320][round % 6];
      const notes = Array.from({ length: 10 }, (_, i) => n(50 + i * 2, Math.floor((rand() * 3840) / grid) * grid, grid * (1 + Math.floor(rand() * 4))));
      const at = displayNotes(notes, 5760, C44);
      for (const x of notes) expect(at.find((d) => d.id === x.id)).toMatchObject({ start: x.start, end: x.start + x.dur });
    }
  }, 60_000);
});
