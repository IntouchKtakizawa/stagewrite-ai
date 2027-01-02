import { describe, expect, it, vi } from 'vitest';
import { defaultsFor, generateSong, readRequest, ROLES } from '.';
import { patternNotes } from '../../audio/patterns';

vi.setConfig({ testTimeout: 60_000 });

const read = (text: string) => readRequest(text).settings;
const said = (text: string) => readRequest(text).understood.map((u) => `${u.words}: ${u.meaning}`);

describe('a request in words', () => {
  const SENTENCE = 'Generate a dark melodic trap instrumental at 145 BPM with atmospheric piano, deep 808s, fast hi-hat rolls and a cinematic introduction.';
  it('reads the whole of the example', () => {
    const { settings, ignored, understood } = readRequest(SENTENCE);
    expect(ignored).toEqual([]);
    expect(settings).toMatchObject({ style: 'trap', mood: 'dark', bpm: 145, sounds: { chords: 'grand-salamander', bass: 'bass-boom-deep' }, wants: [{ section: 'intro', manner: 'cinematic' }] });
    expect(settings.bassWeight).toBeGreaterThan(0.85); expect(settings.drumVariation).toBeGreaterThan(0.85); expect(settings.melodyComplexity).toBeGreaterThan(0.55);
    for (const role of ['drums', 'bass', 'chords', 'pad', 'lead', 'texture', 'transitions'] as const) expect(settings.roles).toContain(role);
    expect(understood.map((u) => u.words)).toEqual(['dark', 'melodic', 'trap', 'instrumental', 'at 145 BPM', 'atmospheric piano', 'deep 808s', 'fast hi-hat rolls', 'cinematic introduction']);
  });
  it('hears the rolls and the introduction in the song, and not only in the settings', () => {
    const plain = defaultsFor('trap'), with_ = readRequest(SENTENCE).settings, rolls = (p: ReturnType<typeof generateSong>) => p.patterns.reduce((n, x) => n + x.lanes.filter((l) => l.note === 42 || l.note === 44).flatMap((l) => l.steps).filter((s) => s.roll || s.shift).length, 0);
    let a = 0, b = 0;
    for (let seed = 1; seed < 9; seed++) {
      const p = generateSong(with_, seed), q = generateSong(plain, seed);
      a += rolls(p); b += rolls(q);
      expect(p.recipe!.sections[p.sections[0].id]).toBe('intro'); expect(p.sections[0].bars).toBe(8);
      expect(patternNotes(p).some((n) => n.channel === 'gen-drums' && n.tick < 8 * 1920)).toBe(false);
      for (const id of ['gen-pad', 'gen-chords', 'gen-texture', 'gen-transitions']) expect(p.sections[0].notes[id].length).toBeGreaterThan(0);
    }
    expect(a).toBeGreaterThan(b * 1.3);
  });
  it.each([
    ['a trap song', 'trap'], ['some rap', 'rap'], ['UK drill', 'drill'], ['lo-fi hip hop beats', 'lofi'], ['LoFi', 'lofi'], ['boom-bap', 'boombap'], ['an R&B slow jam', 'rnb'], ['rnb', 'rnb'], ['deep house', 'house'], ['EDM', 'edm'], ['synth-pop', 'electropop'], ['retrowave', 'synthwave'], ['hip-hop', 'hiphop'], ['techno', 'techno'], ['freestyle', 'freestyle'], ['something experimental', 'experimental'],
  ])('style: %s', (text, style) => expect(read(text).style).toBe(style));
  it.each([
    ['in F# minor', 6, 'minor'], ['f# minor', 6, 'minor'], ['in the key of Bb major', 10, 'major'], ['key: C', 0, null], ['F#m', 6, 'minor'], ['Am', 9, 'minor'], ['in E flat', 3, null], ['D dorian', 2, 'dorian'], ['in A minor', 9, 'minor'], ['in C harmonic minor', 0, 'harmonic'], ['C♯ phrygian', 1, 'phrygian'],
  ] as const)('key: %s', (text, tonic, mode) => { const s = read(`trap ${text}`); expect(s.tonic).toBe(tonic); expect(s.mode).toBe(mode ?? defaultsFor('trap').mode); });
  it('does not take an article for a key', () => {
    expect(read('house in a major key')).toMatchObject({ tonic: defaultsFor('house').tonic, mode: 'major' });
    expect(read('a minor trap beat')).toMatchObject({ tonic: defaultsFor('trap').tonic, mode: 'minor' });
    expect(readRequest('a beat').ignored).toEqual([]);
  });
  it.each([['2:30', 150], ['three minutes', 180], ['3 min', 180], ['90 seconds', 90], ['two and a half minutes', 150], ['a minute and a half', 90], ['1 minute 20 seconds', 80], ['2m', 120], ['half a minute', 30], ['1.5 minutes', 90]])('length: %s', (text, seconds) => expect(read(`trap, ${text}`).seconds).toBe(seconds));
  it.each([['at 145 BPM', 145], ['150bpm', 150], ['tempo 98', 98], ['bpm: 133', 133], ['at 128', 128], ['tempo of 999', null], ['20 bpm', 40]])('tempo: %s', (text, bpm) => expect(read(`house ${text}`).bpm).toBe(bpm ?? defaultsFor('house').bpm));
  it('leaves parts out', () => {
    expect(read('trap, no drums').roles).not.toContain('drums');
    const s = read('techno without melody, pads or percussion');
    for (const r of ['lead', 'counter', 'pad', 'percussion'] as const) expect(s.roles).not.toContain(r);
    expect(s.roles).toContain('drums');
    expect(read('only drums and bass').roles).toEqual(['drums', 'bass']);
  });
  it('gives instruments a part', () => {
    expect(read('trap with flute melody and strings').sounds).toMatchObject({ lead: 'rec-flute', pad: 'string-section' });
    expect(read('boom bap with piano chords and a piano lead').sounds).toMatchObject({ chords: 'grand-salamander', lead: 'grand-salamander' });
    expect(read('drill with sliding 808s').sounds.bass).toBe('bass-boom-slide');
    expect(read('house with arps').roles).toContain('arp');
  });
  it('reads energy, swing and detail', () => {
    expect(read('high energy house').energy).toBeGreaterThan(0.8); expect(read('energy 20%').energy).toBe(0.2);
    expect(read('trap with heavy swing').swing).toBe(0.8); expect(read('straight boom bap').swing).toBe(0); expect(read('swing 60%').swing).toBe(0.6);
    expect(read('lofi with simple chords').complexity).toBeLessThan(0.3); expect(read('lofi with jazzy chords').complexity).toBeGreaterThan(0.7);
    expect(read('trap with simple drums').drumVariation).toBeLessThan(0.2);
    expect(read('uplifting trap').mood).toBe('uplifting'); expect(read('sad piano lofi').mood).toBe('melancholic');
  });
  it('imitates nobody, and says so', () => {
    for (const [text, name] of [['a Drake type beat', 'Drake'], ['trap like Metro Boomin with piano', 'like Metro Boomin'], ['drill in the style of Pop Smoke at 142', 'in the style of Pop Smoke'], ['lofi inspired by nujabes', 'inspired by nujabes'], ['house like "One More Time"', '"One More Time"']] as const) {
      const r = readRequest(text);
      expect(r.ignored.join(' '), text).toContain(name);
      expect(r.understood.map((u) => u.words).join(' ')).not.toContain(name);
    }
    expect(readRequest('a dark trap type beat').ignored).toEqual([]);
    expect(readRequest('like a trap beat').settings.style).toBe('trap');
    expect(readRequest('trap like Lil House').settings).toMatchObject({ style: 'trap' });
  });
  it('gives back what it does not know, and keeps every word in one place', () => {
    const r = readRequest('trap with a purple banjo and bagpipes');
    expect(r.ignored).toEqual(['purple banjo', 'bagpipes']);
    expect(readRequest('dark and sad trap').ignored).toEqual(['sad']);
    expect(said('dark trap')).toEqual(['dark: Dark mood', 'trap: Trap style']);
  });
  it('changes what is there when it is given settings', () => {
    const base = { ...defaultsFor('lofi'), seconds: 77, tonic: 5, energy: 0.9 };
    expect(readRequest('faster with a flute', base).settings).toMatchObject({ style: 'lofi', seconds: 77, tonic: 5, energy: 0.9, bpm: 92, sounds: { lead: 'rec-flute' } });
    expect(readRequest('make it techno', base).settings).toMatchObject({ style: 'techno', seconds: 77, tonic: 5, bpm: 133 });
    expect(readRequest('', base).settings).toEqual(base);
    expect(base.sounds).toEqual({});
  });
  it('takes anything at all', () => {
    for (const text of ['', '   ', '!!!', '808', '9999999 bpm', '((((', 'a'.repeat(50000), 'trap '.repeat(2000), '“”‘’\n\t', 'no no no without', '日本語のトラップ', 'ROLES constructor __proto__']) { const r = readRequest(text); expect(r.settings.roles.every((x) => ROLES.includes(x))).toBe(true); expect(generateSong({ ...r.settings, seconds: 20 }, 1).sections.length).toBeGreaterThan(0); }
  });
});
