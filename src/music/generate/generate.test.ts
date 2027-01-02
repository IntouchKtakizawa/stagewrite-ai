import { beforeAll, describe, expect, it, vi } from 'vitest';
import { performed } from '../../audio/performance';
import { layoutSong, renderArrangement } from '../../audio/arrange';
import { patternNotes } from '../../audio/patterns';
import { formatOf } from '../../state/format';
import { DAW_LIMITS, LIMITS, parseProject, sectionKey, type Project } from '../../state/schema';
import { chordAt, chordScale, chordSpans, pcOf, tonesOf } from '../compose/scale';
import type { NoteEvent } from '../notes';
import { barTicks } from '../timing';
import { asNewSong, canPlay, defaultsFor, anotherTake, GEN_MOODS, generateSong, PALETTES, regenerateChords, regeneratePart, regenerateSection, ROLES, STYLES, wasEdited, type GenSettings, type Role, type StyleId } from '.';
import { patchOf } from '../../audio/library/assign';
import { infoOf } from '../../audio/library/catalogue';
import { updateSection } from '../../state/project';
import { STYLE } from './styles';
import { isPeak } from './place';

// Hundreds of whole songs are written here, which takes a while on a busy computer.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);
/** Settings as people would turn them, a different corner for every seed. */
const corner = (style: StyleId, i: number): GenSettings => {
  const s = defaultsFor(style, i % 3 ? GEN_MOODS[i % GEN_MOODS.length] : undefined);
  return { ...s, tonic: (i * 5) % 12, ...(i % 4 === 0 ? {} : { energy: (i % 5) / 4, complexity: ((i * 3) % 5) / 4, drumVariation: ((i * 2) % 5) / 4, melodyComplexity: ((i * 4) % 5) / 4, bassWeight: ((i + 2) % 5) / 4, swing: i % 7 === 0 ? 0.6 : s.swing, seconds: [45, 90, 150, 240][i % 4] }) };
};
const trackOf = (p: Project, role: Role) => p.tracks.find((t) => t.id === p.recipe!.parts.find((x) => x.role === role)?.trackId);
const notesOf = (p: Project, role: Role) => p.sections.map((s) => s.notes[`gen-${role}`] ?? []);
const count = (p: Project, role: Role) => notesOf(p, role).flat().length;
const played = new WeakMap<Project, ReturnType<typeof patternNotes>>();
/** The drum patterns as notes, worked out once for each song. */
const stepsIn = (p: Project) => { let all = played.get(p); if (!all) played.set(p, all = patternNotes(p)); return all; };
const hits = (p: Project, role: Role) => stepsIn(p).filter((n) => n.channel === `gen-${role}`);
const ONE_VOICE: Role[] = ['bass', 'lead', 'counter', 'arp', 'texture'];
/** The first place where two songs differ, or null. Much quicker than a matcher on songs of this size. */
function differ(a: unknown, b: unknown, at = ''): string | null {
  if (a === b) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return `${at}: ${JSON.stringify(a)} and ${JSON.stringify(b)}`;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (x[k] !== undefined || y[k] !== undefined) { const d = k in x && k in y ? differ(x[k], y[k], `${at}.${k}`) : `${at}.${k} is missing`; if (d) return d; }
  return null;
}
const reopened = (p: Project) => differ(parseProject(JSON.parse(JSON.stringify(p))), p);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const kinds = (p: Project) => p.sections.map((s) => p.recipe!.sections[s.id]);
const over = (style: StyleId, change: Partial<GenSettings>, of: (p: Project) => number, seeds = SEEDS.slice(0, 6)) => mean(seeds.map((n) => of(generateSong({ ...defaultsFor(style), ...change }, n))));

describe.each(STYLES)('%s', (style) => {
  let songs: { seed: number; set: GenSettings; p: Project }[] = [];
  beforeAll(() => { songs = SEEDS.map((seed, i) => ({ seed, set: corner(style, i), p: generateSong(corner(style, i), seed) })); });

  it('gives the same song for the same seed, and another one for another seed', () => {
    for (const { seed, set, p } of songs.slice(0, 12)) expect(differ(generateSong(set, seed), p)).toBeNull();
    expect(new Set(songs.map(({ p }) => JSON.stringify([p.sections.map((s) => s.notes), p.patterns]))).size).toBe(songs.length);
    const same = SEEDS.slice(0, 15).map((n) => generateSong(defaultsFor(style), n));
    expect(new Set(same.map((p) => JSON.stringify([p.sections.map((s) => s.notes), p.patterns]))).size).toBe(same.length);
  });

  it('is an ordinary song that the parser does not change, within every limit', () => {
    for (const { p } of songs) {
      expect(reopened(p)).toBeNull();
      expect(p.schemaVersion).toBe(formatOf(p));
      expect(p.sections.length).toBeLessThanOrEqual(LIMITS.sections);
      expect(p.patterns.length).toBeLessThanOrEqual(DAW_LIMITS.patterns);
      expect(p.blocks.length).toBeLessThanOrEqual(DAW_LIMITS.blocks);
      expect(p.automation.length).toBeGreaterThan(0);
      for (const a of p.automation) expect(a.points.length).toBeLessThanOrEqual(DAW_LIMITS.points);
      expect(p.band).toEqual([]);
      for (const t of p.tracks) { const patch = t.patch!; expect(patch.type === 'synth' || patch.type === 'samples' || (patch.type === 'pads' && patch.pads.every((x) => x.sound.startsWith('drum:')))).toBe(true); }
      expect(p.sections.every((s) => s.chords.reduce((n, c) => n + c.beats, 0) === s.bars * 4)).toBe(true);
    }
  });

  it('writes notes inside their section, in range, in key and not over each other', () => {
    // Hundreds of thousands of notes: what is wrong is collected, and looked at once.
    const bad: string[] = [];
    for (const { p, seed } of songs) for (const s of p.sections) {
      const key = sectionKey(p, s), spans = chordSpans(s.chords), ticks = s.bars * barTicks(p.timeSig);
      for (const [id, notes] of Object.entries(s.notes)) {
        const role = id.slice(4) as Role, held = new Map<number, number>(), [low, top] = role === 'bass' ? [24, 62] : role === 'chords' ? [36, 100] : [40, 100];
        let end = 0;
        for (const n of notes) {
          const say = (what: string) => bad.push(`${seed} ${s.name} ${role} ${what} at ${n.start}, ${n.pitch}`);
          if (n.start + n.dur > ticks) say('too long');
          if (![n.start, n.dur, n.pitch, n.vel].every(Number.isInteger) || n.dur <= 0) say('not whole');
          if (role === 'transitions') continue;
          if (n.pitch < low || n.pitch > top) say('out of range');
          // A chord that is struck before the beat belongs to the one that follows.
          const fits = (at: number) => chordScale(chordAt(spans, at), key).has(pcOf(n.pitch));
          if (role !== 'texture' && !fits(n.start) && !(role === 'chords' && fits(n.start + 360))) say('out of key');
          // No key is struck while it is still held, and a single voice has one note at a time.
          if (n.start < (held.get(n.pitch) ?? 0)) say('struck twice');
          held.set(n.pitch, n.start + n.dur);
          if (ONE_VOICE.includes(role)) { if (n.start < end) say('over the one before'); end = n.start + n.dur; }
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('lets every part play, and rests the tune on the chord', () => {
    let strong = 0, good = 0;
    for (const { set, p } of songs) {
      for (const role of set.roles) expect(count(p, role) + hits(p, role).length, role).toBeGreaterThan(0);
      for (const s of p.sections) { const spans = chordSpans(s.chords); for (const n of s.notes['gen-lead'] ?? []) if (n.start % 960 === 0) { strong++; if (tonesOf(chordAt(spans, n.start), sectionKey(p, s)).has(pcOf(n.pitch))) good++; } }
    }
    expect(good / Math.max(1, strong)).toBeGreaterThan(0.95);
  });

  it('moves the bass with the chords: the root is under nearly every change', () => {
    let all = 0, root = 0;
    for (const { p } of songs) for (const s of p.sections) { const notes = s.notes['gen-bass'] ?? []; if (notes.length) for (const x of chordSpans(s.chords)) { const n = notes.find((y) => y.start >= x.start && y.start < x.start + 480); if (n) { all++; if (pcOf(n.pitch) === x.chord.root) root++; } } }
    expect(root / all).toBeGreaterThan(0.93);
  });

  it('puts the backbeat where the style has it', () => {
    for (const { p } of songs) p.sections.forEach((s, i) => {
      if (!isPeak(kinds(p)[i])) return;
      const from = p.markers[i].tick, snares = hits(p, 'drums').filter((n) => n.vel > 0.55 && (n.pitch === 38 || n.pitch === 39 || n.pitch === 40) && n.tick >= from && n.tick < from + 3 * 1920).map((n) => Math.round((n.tick - from) / 120) % 32);
      for (const at of STYLE[style].backbeat) expect(snares.includes(at), `${s.name} ${at}: ${snares}`).toBe(true);
    });
  });

  it('comes within one section of the length that was asked for', () => {
    for (const seconds of [20, 45, 75, 120, 200, 320, 600]) for (const seed of [1, 2, 3]) {
      const p = generateSong({ ...defaultsFor(style), seconds }, seed), { total } = layoutSong(p), bar = 240 / p.bpm;
      expect(Math.abs((total / 1920) * bar - seconds), `${seconds} s`).toBeLessThanOrEqual(Math.max(...p.sections.map((s) => s.bars)) * bar);
    }
  });

  it('differs from one section to the next', () => {
    for (const { p, set } of songs) {
      const force = p.sections.map((s, i) => { const from = p.markers[i].tick, to = from + s.bars * 1920; return (Object.values(s.notes).flat().reduce((n, x) => n + x.vel / 127, 0) + stepsIn(p).filter((n) => n.tick >= from && n.tick < to).reduce((n, x) => n + x.vel, 0)) / s.bars; });
      const of = (want: (k: string) => boolean) => mean(force.filter((_, i) => want(kinds(p)[i])));
      if (kinds(p).includes('intro') && set.roles.includes('drums')) expect(of((k) => isPeak(k as never)), JSON.stringify(force.map(Math.round))).toBeGreaterThan(of((k) => k === 'intro') * 1.25);
    }
  });

  it('writes one part anew and leaves everything else alone', () => {
    const { p } = songs[0];
    for (const role of p.recipe!.settings.roles) {
      const own = regeneratePart(p, role, p.recipe!.parts.find((x) => x.role === role)!.seed);
      expect(own.ok ? differ(own.project, p) : own.reason, role).toBeNull();
      const r = regeneratePart(p, role);
      if (!r.ok) throw new Error(r.reason);
      const q = r.project, id = `gen-${role}`, rest = (x: Project) => ({ ...x, recipe: null, sections: x.sections.map((s) => ({ ...s, notes: Object.fromEntries(Object.entries(s.notes).filter(([k]) => k !== id)) })), blocks: x.blocks.filter((b) => b.trackId !== id), patterns: x.patterns.filter((y) => x.blocks.some((b) => b.patternId === y.id && b.trackId !== id)) });
      expect(differ(rest(q), rest(p))).toBeNull();
      expect(wasEdited(q, role)).toBe(false);
      expect(reopened(q)).toBeNull();
    }
    // Asking again gives something else. A held note or one crash may be all there is to choose, so this looks at the parts that move.
    for (const role of ['drums', 'bass', 'lead'] as const) { const r = regeneratePart(p, role); const mine = (x: Project) => JSON.stringify([notesOf(x, role), hits(x, role)]); expect(r.ok && mine(r.project)).not.toBe(mine(p)); }
  });
  it('takes a sound of its own, and that of the style again', () => {
    const { p } = songs[0], soundOf = (x: Project) => JSON.stringify(x.tracks.find((t) => t.id === 'gen-bass')!.patch), other = ['bass-reese', 'bass-sub'].find((id) => canPlay('bass', id))!;
    const own = regeneratePart(p, 'bass', 5, { sounds: { bass: other } });
    if (!own.ok) throw new Error(own.reason);
    expect(soundOf(own.project)).not.toBe(soundOf(p)); expect(own.project.recipe!.settings.sounds.bass).toBe(other);
    const back = regeneratePart(own.project, 'bass', 5, { sounds: { bass: undefined } });
    if (!back.ok) throw new Error(back.reason);
    expect(back.project.recipe!.settings.sounds.bass).toBeUndefined(); expect(soundOf(back.project)).not.toBe(soundOf(own.project));
  });
  it('lets a take in one section follow other settings, and keeps those of the song', () => {
    const { p } = songs[0], id = p.sections[kinds(p).findIndex((k) => isPeak(k))].id, take = (drumVariation: number, complexity: number) => { const r = regenerateSection(p, id, 7, ['drums'], { drumVariation, complexity }); if (!r.ok) throw new Error(r.reason); return r.project; };
    const calm = take(0, 0), busy = take(1, 1);
    expect(JSON.stringify(hits(calm, 'drums'))).not.toBe(JSON.stringify(hits(busy, 'drums')));
    expect(busy.recipe!.settings).toEqual(p.recipe!.settings);
  });
});

describe('what belongs to one style', () => {
  it('moves the 808 with the kick in trap and drill', () => {
    for (const style of ['trap', 'drill', 'rap'] as const) for (const seed of SEEDS) {
      const p = generateSong({ ...defaultsFor(style), swing: 0 }, seed), kicks = new Set(hits(p, 'drums').filter((n) => n.pitch === 35 || n.pitch === 36).map((n) => Math.round(n.tick / 120)));
      p.sections.forEach((s, i) => {
        if (!isPeak(kinds(p)[i]) && kinds(p)[i] !== 'verse') return;
        const notes = s.notes['gen-bass'] ?? [], from = p.markers[i].tick;
        // A note begins with a kick, or slides out of the one before it.
        expect(notes.filter((n, k) => !kicks.has((from + n.start) / 120) && !(k > 0 && notes[k - 1].start + notes[k - 1].dur === n.start)), `${style} ${seed} ${s.name}`).toEqual([]);
        expect(notes.length).toBeGreaterThan(s.bars / 2);
      });
    }
  });
  it('strikes the 808 and the kick together as they are played, swung or not', () => {
    const apart: string[] = [];
    for (const style of ['trap', 'drill', 'rap'] as const) for (const swing of [0, 0.5]) for (const seed of SEEDS.slice(0, 10)) {
      const p = generateSong({ ...defaultsFor(style), swing }, seed), notes = renderArrangement(p).notes, kicks = notes.filter((n) => n.channel === 'gen-drums' && (n.pitch === 35 || n.pitch === 36)).map((n) => n.tick);
      const bass = notes.filter((n) => n.channel === 'gen-bass').sort((a, b) => a.tick - b.tick);
      for (const [i, s] of p.sections.entries()) if (isPeak(kinds(p)[i])) {
        const from = p.markers[i].tick, to = from + s.bars * 1920;
        // A note that is reached before the last one ends is a slide, and has no attack of its own.
        for (const [k, n] of bass.entries()) if (n.tick >= from && n.tick < to && !(k > 0 && bass[k - 1].tick + bass[k - 1].dur >= n.tick - 2)) { const off = Math.min(...kicks.map((t) => Math.abs(t - n.tick))); if (off > 6) apart.push(`${style} swing ${swing} seed ${seed} ${s.name} ${n.tick - from}: ${off}`); }
      }
    }
    expect(apart).toEqual([]);
  });
  it('slides the 808 most in drill', () => {
    const slides = (p: Project) => notesOf(p, 'bass').reduce((n, list) => n + list.filter((x, i) => i > 0 && list[i - 1].start + list[i - 1].dur === x.start && list[i - 1].pitch !== x.pitch).length, 0) / layoutSong(p).total * 1920;
    expect(over('drill', {}, slides)).toBeGreaterThan(over('trap', {}, slides));
    expect(over('trap', {}, slides)).toBeGreaterThan(0.05);
  });
  it('rolls the hats of trap in threes and in thirty-seconds, and swings boom bap', () => {
    const p = generateSong({ ...defaultsFor('trap'), drumVariation: 0.9 }, 3), hats = [...new Set(hits(p, 'drums').filter((n) => n.pitch === 42 || n.pitch === 44).map((n) => n.tick))].sort((a, b) => a - b), gaps = hats.slice(1).map((t, i) => t - hats[i]);
    expect(gaps.filter((g) => g === 80).length).toBeGreaterThan(4);
    expect(gaps.filter((g) => g === 60).length).toBeGreaterThan(8);
    const b = generateSong(defaultsFor('boombap'), 3);
    expect(b.playback.swing).toBeCloseTo(0.55 * 0.505, 2);
    expect(b.patterns.every((x) => x.swing === b.playback.swing)).toBe(true);
  });
  it('has four on the floor in house and techno, and the bass of house beside it', () => {
    for (const style of ['house', 'techno'] as const) for (const seed of SEEDS.slice(0, 10)) {
      const p = generateSong(defaultsFor(style), seed), i = kinds(p).indexOf('drop'), from = p.markers[i].tick, kicks = new Set(hits(p, 'drums').filter((n) => n.pitch === 36).map((n) => n.tick - from));
      for (let t = 0; t < 1920; t += 480) expect([...kicks].some((k) => Math.abs(k - t) <= 8)).toBe(true);
      if (style === 'house') expect(p.sections[i].notes['gen-bass'].filter((n) => n.start % 480 === 0).length).toBe(0);
    }
  });
  it('speeds up the snare of a build and stops before the drop', () => {
    const p = generateSong(defaultsFor('edm'), 5), i = kinds(p).indexOf('build'), from = p.markers[i].tick, bars = p.sections[i].bars, snares = hits(p, 'drums').filter((n) => n.pitch === 38 && n.tick >= from && n.tick < from + bars * 1920), part = (a: number, b: number) => snares.filter((n) => n.tick - from >= a * bars * 1920 && n.tick - from < b * bars * 1920).length;
    expect(part(0, 0.25) * 2).toBe(part(0.25, 0.5));
    expect(part(0.5, 0.75)).toBeGreaterThan(part(0.25, 0.5));
    expect(snares.filter((n) => n.tick >= from + bars * 1920 - 480)).toHaveLength(0);
    expect(kinds(p)[i + 1]).toBe('drop');
    expect(p.strips['gen-chords'].inserts.find((x) => x.side === 'gen-drums')?.type).toBe('compressor');
  });
  it('says the hook the same way every time, over the same chords', () => {
    for (const style of ['trap', 'electropop', 'lofi'] as const) {
      const p = generateSong(defaultsFor(style), 11), hooks = p.sections.filter((_, i) => kinds(p)[i] === 'hook').map((s) => (s.notes['gen-lead'] ?? []).filter((n) => n.start < 2 * 1920).map((n) => `${n.start}:${n.pitch}`).join());
      expect(hooks.length).toBeGreaterThan(1);
      expect(new Set(hooks).size).toBe(1);
      const verses = p.sections.filter((_, i) => kinds(p)[i] === 'verse');
      expect(JSON.stringify(verses[0].notes) === JSON.stringify(verses[1].notes)).toBe(false);
    }
  });
});

describe('settings', () => {
  const perBar = (of: (p: Project) => number) => (p: Project) => (of(p) / layoutSong(p).total) * 1920;
  it.each(STYLES)('%s: every one changes the song', (style) => {
    const strokes = perBar((p) => hits(p, 'drums').length + hits(p, 'percussion').length + p.sections.flatMap((s) => Object.values(s.notes)).flat().length);
    expect(over(style, { energy: 0.95 }, strokes)).toBeGreaterThan(over(style, { energy: 0.1 }, strokes) * 1.15);
    const rich = (p: Project) => mean(p.sections.flatMap((s) => s.chords.map((c) => tonesOf(c, p).size))) + mean(notesOf(p, 'chords').map((l) => new Set(l.map((n) => n.pitch)).size)) / 10;
    expect(over(style, { complexity: 0.95 }, rich)).toBeGreaterThan(over(style, { complexity: 0.05 }, rich));
    const varied = (p: Project) => new Set(p.patterns.filter((x) => x.id.startsWith('gen-drums')).map((x) => JSON.stringify(x.lanes))).size + hits(p, 'drums').length / 200;
    expect(over(style, { drumVariation: 0.95 }, varied)).toBeGreaterThan(over(style, { drumVariation: 0.05 }, varied));
    const tune = (p: Project) => mean(p.sections.filter((_, i) => isPeak(kinds(p)[i])).map((s) => (s.notes['gen-lead'] ?? []).length / s.bars));
    expect(over(style, { melodyComplexity: 0.95 }, tune)).toBeGreaterThan(over(style, { melodyComplexity: 0.05 }, tune) * 1.2);
    const weight = (p: Project) => trackOf(p, 'bass')!.volume * mean(notesOf(p, 'bass').flat().map((n: NoteEvent) => n.dur * (60 - n.pitch)));
    expect(over(style, { bassWeight: 0.95 }, weight)).toBeGreaterThan(over(style, { bassWeight: 0.05 }, weight) * 1.15);
    const swung = generateSong({ ...defaultsFor(style), swing: 1 }, 1), straight = generateSong({ ...defaultsFor(style), swing: 0 }, 1), even = (p: Project) => stepsIn(p).filter((n) => n.tick % 240 === 120).length;
    expect(swung.playback.swing).toBeGreaterThan(0.5); expect(straight.playback.swing).toBe(0);
    expect(even(straight)).toBeGreaterThan(even(swung));
  });
  it('hears the mood in the sounds, the filters, the key and the tune', () => {
    for (const style of STYLES) {
      const at = (mood: GenSettings['mood'], one = {}) => SEEDS.slice(0, 12).map((n) => generateSong({ ...defaultsFor(style, mood), sounds: one }, n)), sounds = (list: Project[]) => new Set(list.flatMap((p) => p.tracks.map((t) => (t.patch!.type === 'samples' ? t.patch!.set : t.patch!.type === 'synth' ? t.patch!.preset : t.patch!.type === 'pads' ? t.patch!.name : ''))));
      const dark = at('dark'), light = at('uplifting'), a = sounds(dark), b = sounds(light), pitch = (list: Project[]) => mean(list.flatMap((p) => notesOf(p, 'lead').flat().map((n) => n.pitch)));
      expect([...a].filter((x) => !b.has(x)).length, style).toBeGreaterThan(0);
      // With one instrument for both. Each has a range of its own.
      const one = { lead: 'pluck-glass' };
      expect(pitch(at('uplifting', one))).toBeGreaterThan(pitch(at('dark', one)) + 3);
      expect(dark[0].mode).not.toBe(style === 'synthwave' || style === 'altrnb' || style === 'trap' || style === 'drill' ? 'x' : light[0].mode);
      const tone = (p: Project) => p.strips.master.inserts.find((x) => x.type === 'eq3')!.params.high;
      expect(tone(light[0])).toBeGreaterThan(tone(dark[0]));
    }
  });
  it('takes sounds and parts as they are asked for, and ignores a sound that cannot play the part', () => {
    const p = generateSong({ ...defaultsFor('trap'), roles: ['bass', 'chords', 'drums'], sounds: { chords: 'harp', bass: 'no-such-sound', drums: 'kit-chip' } }, 1);
    expect(p.tracks.map((t) => t.name)).toEqual(['Drums', 'Bass', 'Chords']);
    expect(trackOf(p, 'chords')!.patch).toMatchObject({ preset: 'harp' });
    expect(trackOf(p, 'drums')!.patch!.name).toMatch(/chip|bit|arcade/i);
    expect(canPlay('bass', (trackOf(p, 'bass')!.patch as { preset: string }).preset)).toBe(true);
    expect(canPlay('drums', 'harp')).toBe(false);
  });
  it('adds sections that were asked for, and makes a cinematic intro', () => {
    const wants: GenSettings['wants'] = [{ section: 'intro', manner: 'cinematic' }, { section: 'bridge' }], p = generateSong({ ...defaultsFor('trap'), seconds: 60, wants }, 2), q = generateSong({ ...defaultsFor('trap'), seconds: 60 }, 2);
    expect(kinds(p)[0]).toBe('intro'); expect(kinds(p)).toContain('bridge');
    expect(p.sections[0].bars).toBe(8);
    expect(p.sections[0].notes['gen-pad'].length).toBeGreaterThan(0);
    expect(hits(p, 'drums').filter((n) => n.tick < 8 * 1920)).toHaveLength(0);
    expect(p.sections[0].notes).not.toEqual(q.sections[0].notes);
  });
  it('survives odd requests', () => {
    for (const style of STYLES) {
      expect(generateSong({ ...defaultsFor(style), roles: [] }, 1).tracks).toEqual([]);
      for (const role of ROLES) { const p = generateSong({ ...defaultsFor(style), roles: [role], seconds: 5 }, 9); expect(p.tracks).toHaveLength(1); expect(count(p, role) + hits(p, role).length, `${style} ${role}`).toBeGreaterThan(0); }
      const long = generateSong({ ...defaultsFor(style), seconds: 900, drumVariation: 1, energy: 1, complexity: 1, melodyComplexity: 1 }, 4);
      expect(reopened(long)).toBeNull();
      // The drums rest in a breakdown, and nowhere else.
      const bars = long.sections.reduce((n, s, i) => n + (kinds(long)[i] === 'breakdown' ? 0 : s.bars), 0);
      expect(new Set(hits(long, 'drums').map((n) => Math.floor(n.tick / 1920))).size).toBeGreaterThan(bars * 0.9);
    }
    expect(generateSong({} as GenSettings, Number.NaN).tracks.length).toBeGreaterThan(0);
    const a = asNewSong(generateSong(defaultsFor('trap'), 1)), b = asNewSong(generateSong(defaultsFor('trap'), 1));
    expect(a.id).not.toBe(b.id); expect(a.createdAt).toBe(a.updatedAt);
  });
});

describe('writing anew in a song that was changed', () => {
  const song = () => generateSong(defaultsFor('trap'), 21);
  it('follows chords, sections and names as they are now', () => {
    let p = song();
    // Every chord becomes F sharp major, one section is gone, one is new and one has another metre.
    p = { ...p, sections: p.sections.filter((_, i) => i !== 1).map((s) => ({ ...s, chords: s.chords.map((c) => ({ ...c, root: 6, quality: '' as const })) })) };
    p = { ...p, sections: [...p.sections, { id: 'mine', name: 'My chorus', chords: [], repeat: 2, bars: 4, notes: {}, timeSig: { num: 3, den: 4 } }] };
    const from = layoutSong(p).segments;
    for (const role of p.recipe!.settings.roles) {
      const r = regeneratePart(p, role, 5);
      if (!r.ok) throw new Error(r.reason);
      expect(reopened(r.project)).toBeNull();
      if (role === 'bass') { const roots = r.project.sections[1].notes['gen-bass'].filter((n) => n.start % 1920 === 0); expect(roots.length).toBeGreaterThan(0); expect(roots.every((n) => pcOf(n.pitch) === 6)).toBe(true); }
      if (role === 'drums') for (const seg of from.slice(-2)) expect(hits(r.project, 'drums').some((n) => n.tick >= seg.start && n.tick < seg.start + seg.length)).toBe(true);
      if (role === 'lead') { const last = r.project.sections.at(-1)!; expect(last.notes['gen-lead'].length).toBeGreaterThan(0); expect(Math.max(...last.notes['gen-lead'].map((n) => n.start + n.dur))).toBeLessThanOrEqual(4 * 1440); }
    }
  });
  it('knows whether a hand was there', () => {
    const p = song(), roles = p.recipe!.settings.roles, edited = (x: Project) => roles.filter((r) => wasEdited(x, r));
    expect(edited(p)).toEqual([]);
    expect(edited({ ...p, name: 'Other', bpm: 90, sections: p.sections.map((s) => ({ ...s, name: 'x', chords: [] })) })).toEqual([]);
    expect(edited(parseProject(JSON.parse(JSON.stringify(p)))!)).toEqual([]);
    const i = p.sections.findIndex((s) => s.notes['gen-bass']?.length), bass = p.sections[i].notes['gen-bass'];
    const put = (notes: NoteEvent[]): Project => ({ ...p, sections: p.sections.map((s, k) => (k === i ? { ...s, notes: { ...s.notes, 'gen-bass': notes } } : s)) });
    expect(edited(put(bass.map((n, k) => (k ? n : { ...n, pitch: n.pitch + 1 }))))).toEqual(['bass']);
    expect(edited(put([]))).toEqual(['bass']);
    const used = p.blocks.find((b) => b.trackId === 'gen-drums')!.patternId;
    expect(edited({ ...p, patterns: p.patterns.map((x) => (x.id === used ? { ...x, lanes: x.lanes.slice(1) } : x)) })).toEqual(['drums']);
    expect(edited({ ...p, sections: [...p.sections, { ...p.sections[i], id: 'copy' }] })).toEqual([]);
    const r = regeneratePart(put([]), 'bass');
    expect(r.ok && edited(r.project)).toEqual([]);
  });
  it('changes a sound or a setting for one part', () => {
    const p = song(), r = regeneratePart(p, 'lead', undefined, { melodyComplexity: 1, sounds: { lead: 'violin' } });
    if (!r.ok) throw new Error(r.reason);
    expect(trackOf(r.project, 'lead')!.patch).toMatchObject({ preset: 'violin' });
    expect(r.project.recipe!.settings).toEqual({ ...p.recipe!.settings, sounds: { lead: 'violin' } });
    expect(r.project.strips).toEqual(p.strips);
    expect(count(r.project, 'lead')).toBeGreaterThan(count(p, 'lead'));
  });
  it('writes one section anew', () => {
    const p = song(), id = p.sections[1].id, r = regenerateSection(p, id);
    if (!r.ok) throw new Error(r.reason);
    const q = r.project, from = p.markers[1].tick, to = p.markers[2].tick, away = (x: Project) => patternNotes(x).filter((n) => n.tick < from || n.tick >= to);
    expect(q.sections.filter((s) => s.id !== id)).toEqual(p.sections.filter((s) => s.id !== id));
    expect(q.sections[1].notes).not.toEqual(p.sections[1].notes);
    expect(q.sections[1].chords).toEqual(p.sections[1].chords);
    expect(away(q)).toEqual(away(p));
    expect(q.tracks).toEqual(p.tracks); expect(q.strips).toEqual(p.strips);
    expect(p.recipe!.settings.roles.filter((x) => wasEdited(q, x))).toEqual([]);
    expect(reopened(q)).toBeNull();
    const again = regenerateSection(q, id);
    expect(again.ok && again.project.sections[1].notes).not.toEqual(q.sections[1].notes);
    const one = regenerateSection(p, id, 3, ['bass']);
    expect(one.ok && { ...one.project.sections[1].notes, 'gen-bass': 0 }).toEqual({ ...p.sections[1].notes, 'gen-bass': 0 });
  });
  it('gives a reason instead of failing', () => {
    const p = song(), why = (r: ReturnType<typeof regeneratePart>) => (r.ok ? '' : r.reason);
    expect(why(regeneratePart({ ...p, recipe: undefined }, 'bass'))).toMatch(/not made by the song generator/);
    expect(why(regeneratePart({ ...p, tracks: p.tracks.filter((t) => t.id !== 'gen-bass') }, 'bass'))).toMatch(/no longer in the song: bass/);
    expect(why(regeneratePart(p, 'arp'))).toMatch(/without this part/);
    expect(why(regeneratePart({ ...p, tracks: p.tracks.map((t) => ({ ...t, kind: 'audio' as const })) }, 'bass'))).toMatch(/recordings/);
    expect(why(regeneratePart({ ...p, sections: [] }, 'bass'))).toMatch(/no sections/);
    expect(why(regenerateSection(p, 'gone'))).toMatch(/no longer/);
    expect(why(regenerateSection({ ...p, recipe: undefined }, 's1'))).toMatch(/not made/);
    expect(wasEdited({ ...p, recipe: undefined }, 'bass')).toBe(false);
    // Without its drums, the bass keeps to the kick the style would have.
    const bare = regeneratePart({ ...p, tracks: p.tracks.filter((t) => t.id !== 'gen-drums'), blocks: p.blocks.filter((b) => b.trackId !== 'gen-drums') }, 'bass');
    expect(bare.ok && count(bare.project, 'bass')).toBeGreaterThan(20);
  });
});

describe('a song whose tempo and swing were changed by hand', () => {
  it('gets new effects and drums that fit it as it is now', () => {
    const p = { ...generateSong({ ...defaultsFor('trap'), bpm: 140, sounds: { transitions: 'kit-motion' } }, 5), bpm: 100 };
    const moved = { ...p, playback: { ...p.playback, swing: 0.2 } }, fx = regeneratePart(moved, 'transitions', 9), drums = regeneratePart(moved, 'drums', 9);
    if (!fx.ok || !drums.ok) throw new Error('not written');
    const rises = fx.project.sections.flatMap((s) => (s.notes['gen-transitions'] ?? []).filter((n) => n.pitch === 97 || n.pitch === 99).map((n) => ({ n, left: s.bars * 1920 - n.start })));
    expect(rises.length).toBeGreaterThan(0);
    // Four seconds, or two, before the seam at 100 BPM and not at 140.
    for (const { n, left } of rises) expect(Math.abs(left - ((n.pitch === 97 ? 4 : 2) * 100 * 480) / 60)).toBeLessThanOrEqual(60);
    const mine = new Set(drums.project.blocks.filter((b) => b.trackId === 'gen-drums').map((b) => b.patternId));
    for (const x of drums.project.patterns) if (mine.has(x.id)) expect(x.swing).toBe(0.2);
  });
});

describe('the sounds of the styles', () => {
  it('come with the app and ask for no credit, and nothing in front is an imitation of what was recorded', () => {
    for (const style of STYLES) for (const seed of SEEDS.slice(0, 5)) for (const t of generateSong(defaultsFor(style), seed).tracks) {
      if (t.patch?.type === 'samples') expect(infoOf(t.patch.set)!.source.licence, t.patch.set).not.toMatch(/BY/);
      if (t.patch?.type === 'synth' && ['gen-chords', 'gen-lead', 'gen-counter'].includes(t.id) && !['trumpet', 'clarinet'].includes(t.patch.preset)) expect(infoOf(t.patch.preset), `${style} ${t.name} ${t.patch.preset}`).toBeUndefined();
      expect(JSON.stringify(t.patch)).not.toContain('sample:');
      if (t.patch?.type === 'pads') expect(t.patch.pads.every((x) => x.sound.startsWith('drum:')), t.name).toBe(true);
    }
  });
  it('are all in the app, and named for moods that exist', () => {
    const wrong = STYLES.flatMap((style) => ROLES.flatMap((role) => STYLE[style].sounds[role].split(' ').flatMap((x) => {
      const [id, moods] = x.split(':');
      return canPlay(role, id) && (moods?.split(',') ?? []).every((m) => (GEN_MOODS as readonly string[]).includes(m)) ? [] : [`${style} ${role} ${x}`];
    })));
    expect(wrong).toEqual([]);
  });
  it('have a pad for every stroke that is written for them', () => {
    const silent: string[] = [];
    for (const style of STYLES) for (const drums of STYLE[style].sounds.drums.split(' ').map((x) => `kit-${x.split(':')[0]}`)) {
      const p = generateSong({ ...defaultsFor(style), drumVariation: 1, energy: 1, complexity: 1, seconds: 90, sounds: { drums } }, 3);
      for (const t of p.tracks) if (t.patch?.type === 'pads') {
        const have = new Set(t.patch.pads.map((x) => x.note)), notes = [...stepsIn(p).filter((n) => n.channel === t.id), ...p.sections.flatMap((s) => s.notes[t.id] ?? [])];
        for (const n of new Set(notes.map((x) => x.pitch))) if (!have.has(n)) silent.push(`${style} ${t.name} ${drums} ${n}`);
      }
    }
    expect(silent).toEqual([]);
  });
});

describe('songs that hold together', () => {
  const places = (p: Project) => p.sections.map((s) => ({ s, kind: p.recipe!.sections[s.id] }));
  const rhythm = (l: NoteEvent[], from: number, bars = 2) => l.filter((n) => n.start >= from && n.start < from + bars * 1920).map((n) => n.start - from).join();

  it('says the idea of a hook again inside it, and in the hooks that follow', () => {
    let again = 0, all = 0;
    for (const style of STYLES) for (const seed of SEEDS.slice(0, 6)) {
      const p = generateSong({ ...defaultsFor(style), seconds: 180 }, seed), hooks = places(p).filter((x) => isPeak(x.kind) && x.s.bars >= 8).map((x) => x.s.notes['gen-lead'] ?? []).filter((l) => l.length);
      for (const l of hooks) { all++; if ([2, 4, 6].some((b) => rhythm(l, b * 1920) === rhythm(l, 0)) || rhythm(l, 0, 1) === rhythm(l, 4 * 1920, 1)) again++; }
      for (const l of hooks) expect(rhythm(l, 0), `${style} ${seed}`).toBe(rhythm(hooks[0], 0));
    }
    expect(again / all).toBeGreaterThan(0.8);
  });
  it('leaves the verse to the voice, more so when more room is asked for', () => {
    const share = (space: number) => mean(STYLES.flatMap((style) => SEEDS.slice(0, 4).map((seed) => mean(places(generateSong({ ...defaultsFor(style), space }, seed)).filter((x) => x.kind === 'verse').map(({ s }) => (s.notes['gen-lead'] ?? []).reduce((a, n) => a + n.dur, 0) / (s.bars * 1920))))));
    const tight = share(0), usual = share(0.5);
    expect(usual).toBeLessThan(0.2); expect(tight).toBeGreaterThan(usual); expect(share(1)).toBeLessThanOrEqual(usual);
  });
  it('holds chords of a guitar with one hand: one note on a string, within four frets', () => {
    const open = [40, 45, 50, 55, 59, 64], wrong: string[] = [];
    for (const palette of ['trap-guitar', 'rnb-guitar', 'indie-folk', 'indie-electric', 'boombap-jazz', 'pop-guitar', 'hiphop-guitar'] as const) for (const seed of SEEDS.slice(0, 5)) {
      const p = generateSong({ ...defaultsFor(palette.split('-')[0] as StyleId), palette, sounds: { chords: 'guitar-steel' } }, seed);
      for (const { s } of places(p)) {
        const at = new Map<number, NoteEvent[]>();
        for (const n of s.notes['gen-chords'] ?? []) if (n.string !== undefined) at.set(n.start, [...at.get(n.start) ?? [], n]);
        for (const [t, l] of at) {
          const frets = l.map((n) => n.pitch - open[n.string!]), held = frets.filter((f) => f > 0);
          if (new Set(l.map((n) => n.string)).size !== l.length || frets.some((f) => f < 0 || f > 15) || Math.max(...held, 0) - Math.min(...held, 99) > 4) wrong.push(`${palette} ${seed} ${s.name} ${t}: ${frets}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });
  it('lets a first voice and its chords move by small steps', () => {
    for (const style of ['rnb', 'neosoul', 'lofi', 'pop'] as const) for (const seed of SEEDS.slice(0, 6)) {
      const p = generateSong({ ...defaultsFor(style), sounds: { chords: 'grand-salamander' } }, seed), tops: number[] = [];
      for (const { s } of places(p)) for (const x of chordSpans(s.chords)) { const l = (s.notes['gen-chords'] ?? []).filter((n) => n.start >= x.start && n.start < x.end && n.pitch >= 55); if (l.length) tops.push(Math.max(...l.map((n) => n.pitch))); }
      expect(mean(tops.slice(1).map((t, i) => Math.abs(t - tops[i]))), `${style} ${seed}`).toBeLessThan(5);
    }
  });
  it('plays machines on the grid, as they always were, and people by hand', () => {
    for (const style of ['trap', 'techno', 'edm'] as const) {
      const p = generateSong({ ...defaultsFor(style), sounds: { chords: 'grand-salamander' } }, 5), arr = renderArrangement(p), out = performed(arr), of = (a: typeof arr, id: string) => JSON.stringify(a.notes.filter((n) => n.channel === id).map((n) => [n.tick, n.pitch, n.vel]).sort());
      if (STYLE[style].loose <= 0.05) expect(of(out, 'gen-drums')).toBe(of(arr, 'gen-drums'));
      expect(JSON.stringify(out.notes.filter((n) => n.channel === 'gen-chords'))).not.toBe(JSON.stringify(arr.notes.filter((n) => n.channel === 'gen-chords')));
    }
  });
  it('names kinds that exist, with sounds that can play their part', () => {
    const ids = STYLES.flatMap((s) => PALETTES[s].map((x) => x.id)), wrong = STYLES.flatMap((s) => PALETTES[s].flatMap((x) => Object.entries(x.sounds).flatMap(([r, t]) => t.split(' ').filter((w) => !canPlay(r as Role, r === 'percussion' ? `kit-${w}` : w.split(':')[0])).map((w) => `${x.id} ${r} ${w}`))));
    expect(new Set(ids).size).toBe(ids.length); expect(wrong).toEqual([]);
    for (const s of STYLES) for (const x of PALETTES[s]) expect(generateSong({ ...defaultsFor(s), palette: x.id, seconds: 30 }, 4).tracks.length).toBeGreaterThan(3);
  });
  it('writes other chords and what follows them, and leaves the drums, the sounds and the mixer', () => {
    for (const style of STYLES) {
      const p = generateSong(defaultsFor(style), 9), r = regenerateChords(p);
      if (!r.ok) throw new Error(r.reason);
      const q = r.project, names = (x: Project) => x.sections.map((s) => s.chords.map((c) => `${c.root}${c.quality}`).join()).join(';');
      expect(names(q), style).not.toBe(names(p));
      for (const k of ['tracks', 'patterns', 'blocks', 'strips', 'automation', 'performance'] as const) expect(differ(q[k], p[k])).toBeNull();
      expect(JSON.stringify(notesOf(q, 'bass'))).not.toBe(JSON.stringify(notesOf(p, 'bass')));
      expect(ROLES.filter((role) => wasEdited(q, role))).toEqual([]); expect(reopened(q)).toBeNull();
      // In one section alone, the others stay.
      const one = regenerateChords(p, 77, p.sections[1].id);
      if (!one.ok) throw new Error(one.reason);
      expect(differ(one.project.sections.filter((_, i) => i !== 1), p.sections.filter((_, i) => i !== 1))).toBeNull();
      expect(names(one.project)).not.toBe(names(p));
    }
  });
  it('keeps the timeline together when new chords are written over a section that had grown', () => {
    const p = generateSong(defaultsFor('pop'), 4), long = updateSection(p, 1, (s) => ({ ...s, chords: [...s.chords, { ...s.chords[0], id: 'more', beats: 16 }] }));
    const starts = (q: Project) => JSON.stringify(layoutSong(q).segments), r = regenerateChords(long);
    if (!r.ok) throw new Error(r.reason);
    expect(starts(long)).not.toEqual(starts(p)); expect(starts(r.project)).toEqual(starts(long));
    expect(differ(r.project.blocks, long.blocks)).toBeNull(); expect(r.project.markers).toEqual(long.markers);
  });
  it('strikes a chord where another figure takes over in the second half', () => {
    const late: string[] = [];
    for (const style of STYLES) for (const seed of SEEDS.slice(0, 5)) {
      const p = generateSong({ ...defaultsFor(style), seconds: 150, sounds: { chords: 'grand-salamander' } }, seed), seen = new Map<string, number>();
      for (const { s, kind } of places(p)) {
        const nth = seen.get(kind) ?? 0, half = s.bars / 2 * 1920, l = s.notes['gen-chords'] ?? []; seen.set(kind, nth + 1);
        if (!nth || s.bars < 8 || !['verse', 'hook'].includes(kind) || l.length < 8) continue;
        // Something sounds within the first beat and a half, struck there or held into it.
        if (!l.some((n) => n.start < half + 720 && n.start + n.dur > half + 20)) late.push(`${style} ${seed} ${s.name}`);
      }
    }
    expect(late).toEqual([]);
  });
  it('sets the groove of a part and sets it back, and leaves the rest of the playing alone', () => {
    const p = generateSong(defaultsFor('neosoul'), 4), id = 'gen-chords', was = p.performance!.channels[id];
    const own: Project = { ...p, performance: { ...p.performance!, channels: { ...p.performance!.channels, [id]: { ...was, preset: 'jazz' } } } };
    const a = regeneratePart(own, 'chords', 5, { groove: 1 }); if (!a.ok) throw new Error(a.reason);
    expect(a.project.performance!.channels[id]).toMatchObject({ preset: 'jazz', params: { human: 200 } }); expect(reopened(a.project)).toBeNull();
    const b = regeneratePart(a.project, 'chords', 6, { groove: 0.5 }); if (!b.ok) throw new Error(b.reason);
    expect(b.project.performance!.channels[id].params?.human).toBe(was.params?.human); expect(b.project.performance!.channels[id].preset).toBe('jazz');
  });
  it('brings the instrument of another kind once, and then leaves what the user puts there', () => {
    const p = generateSong({ ...defaultsFor('trap'), palette: 'trap-piano' }, 4), set = (q: Project) => { const x = q.tracks.find((t) => t.id === 'gen-chords')!.patch!; return x.type === 'samples' ? x.set : x.type; };
    const go = (q: Project, palette?: string) => { const r = regeneratePart(q, 'chords', 8, { palette }); if (!r.ok) throw new Error(r.reason); return r.project; };
    const guitar = go(p, 'trap-guitar'); expect(set(guitar)).toMatch(/^guitar-/); expect(reopened(guitar)).toBeNull();
    const harp: Project = { ...guitar, tracks: guitar.tracks.map((t) => (t.id === 'gen-chords' ? { ...t, patch: patchOf('harp')! } : t)) };
    expect(set(go(harp, 'trap-guitar'))).toBe('harp');
  });
  it('looks for a take with other notes', () => {
    for (const style of STYLES) for (const role of ['pad', 'chords', 'lead'] as const) {
      const p = generateSong(defaultsFor(style), 9);
      if (!p.tracks.some((t) => t.id === `gen-${role}`)) continue;
      const r = anotherTake(p, 3, (seed) => regeneratePart(p, role, seed));
      expect(r.ok && !r.same, `${style} ${role}`).toBe(true);
    }
  });
});
