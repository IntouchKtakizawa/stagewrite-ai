import { describe, expect, it } from 'vitest';
import { encodePcm, encodeWav, wavBytes } from '../../audio/wav';
import { uid, type Chord } from '../../music/theory';
import { barTicks } from '../../music/timing';
import { upsertSong } from '../../state/library';
import { newProject, setTimeSignature } from '../../state/project';
import { chartBars, chordChart } from './chordChart';
import { withoutSilence, type Mix } from './exportAudio';
import { readImportFile } from './importFile';
import { backupJson, readSongsJson, songJson, withFreshIds } from './songFiles';
import { openArchive, readEntry } from './archive';
import { toMxl } from './mxl';
import { toMusicXml } from './musicxmlBridge';
import { scoreFromMxl } from './zip';

const chord = (root: number, beats: number): Chord => ({ id: uid(), root, quality: '', beats });

describe('chord chart', () => {
  const four = { num: 4, den: 4 } as const;
  it('puts chords on their beats', () => {
    const bars = (cs: Chord[], n: number, ts: Parameters<typeof chartBars>[2] = four) => chartBars(cs, n * barTicks(ts), ts, false);
    expect(bars([chord(0, 4), chord(5, 2), chord(7, 2), chord(9, 8)], 5)).toEqual(['C', 'F / G /', 'A', '%', 'N.C.']);
    expect(bars([chord(0, 1.5), chord(7, 2.5)], 1)).toEqual(['C(1.5) G(2.5)']);
    expect(bars([chord(0, 6), chord(7, 2)], 2)).toEqual(['C', 'C / G /']);
    expect(bars([chord(0, 3), chord(7, 1.5), chord(5, 1.5)], 2, { num: 6, den: 8 })).toEqual(['C', 'G F']);
    expect(bars([chord(0, 1)], 1)).toEqual(['C']);
  });
  it('puts the words of a section under its chords, and loses none', () => {
    const base = newProject(), [s] = base.sections, notes = 'Hum\n\n[Verse]\nMorning\n\n[Lost]\nNobody';
    const text = chordChart({ ...base, notes, sections: [{ ...s, name: 'Verse', chords: [chord(0, 4)], bars: 1 }, { ...s, id: 'b', name: 'Break', chords: [], bars: 4 }] }, false);
    expect(text).toMatch(/Hum\n\n\[Verse\]\n\| C +\|\n +I\n\nMorning\n\n\[Lost\]\nNobody\n\n\[Break\]\n +4 bars without chords\n/);
    expect(text).not.toContain('N.C.');
    for (const w of ['Hum', 'Morning', 'Nobody']) expect(text.split(w)).toHaveLength(2);
  });
  it('cuts the silence off the end of a song, never the song', () => {
    const pcm = [new Float32Array(1000), new Float32Array(1000)], mix = { pcm, peak: 1 } as unknown as Mix;
    pcm[1][300] = 0.1; pcm[0][600] = 0.0001;
    expect(withoutSilence(mix, 100, 2).pcm.map((c) => c.length)).toEqual([306, 306]);
    expect(withoutSilence(mix, 100, 5).pcm[0]).toHaveLength(505);
    pcm[0][999] = 0.1;
    expect(withoutSilence(mix, 100, 5)).toBe(mix);
  });
  it('names the real metre', () => {
    const p = setTimeSignature({ ...newProject(), name: 'Waltz' }, { num: 3, den: 4 });
    const text = chordChart(p, false);
    expect(text).toContain('· 3/4');
    expect(text.split('\n').filter((l) => l.startsWith('|'))).toHaveLength(1);
  });
});

describe('song files', () => {
  it('reads single songs and backups of every version', () => {
    const p = newProject();
    expect(readSongsJson(songJson(p)).songs).toEqual([p]);
    expect(readSongsJson(backupJson([p, newProject()])).songs).toHaveLength(2);
    expect(readSongsJson(JSON.stringify(p)).songs).toHaveLength(1);
    const v2 = { app: 'stagewrite', version: 2, projects: [{ id: 'a', name: 'Old', sections: [{ name: 'V', chords: [{ root: 0, quality: '', beats: 4 }] }] }, { broken: true }] };
    const r = readSongsJson(JSON.stringify(v2));
    expect([r.songs[0].name, r.warnings]).toEqual(['Old', ['1 damaged song cannot be read.']]);
  });
  it('explains files it cannot read', () => {
    expect(() => readSongsJson('{')).toThrow(/damaged/);
    expect(() => readSongsJson('{"app":"stagewrite","projects":[]}')).toThrow(/empty/);
    expect(() => readSongsJson(JSON.stringify({ ...newProject(), schemaVersion: 99 }))).toThrow(/newer StageWrite/);
  });
  it('never takes the id of a song that is already here', async () => {
    const p = newProject();
    await upsertSong(p);
    const out = withFreshIds([p, p, newProject()]);
    expect(new Set([p.id, ...out.map((x) => x.id)]).size).toBe(4);
  });
});

describe('import by content', () => {
  const file = (data: string | Uint8Array<ArrayBuffer>, name: string) => new File([data], name);
  it('recognises files whatever they are called, and refuses the rest politely', async () => {
    expect((await readImportFile(file(songJson(newProject()), 'x.txt'))).kind).toBe('stagewrite');
    await expect(readImportFile(file('hello', 'x.mid'))).rejects.toThrow(/not a MIDI file/);
    await expect(readImportFile(file('hello', 'x.txt'))).rejects.toThrow(/cannot read this kind/);
    await expect(readImportFile(file('', 'x.mid'))).rejects.toThrow(/empty/);
  });
});

describe('compressed MusicXML', () => {
  it('is written as the format asks, gets smaller, and is read back letter for letter', async () => {
    const p = { ...newProject(), name: 'เพลง' }, xml = await toMusicXml(p), file = await toMxl(xml), head = new Uint8Array(await file.slice(0, 80).arrayBuffer());
    // The first entry is not compressed: its name and contents stand at fixed places.
    expect([head[0], head[1], head[8], new TextDecoder().decode(head.subarray(30, 73))]).toEqual([0x50, 0x4b, 0, 'mimetypeapplication/vnd.recordare.musicxml'.padEnd(43, 'P')]);
    const all = await openArchive(file, { entries: 9, total: 1e7 });
    expect([...all.keys()]).toEqual(['mimetype', 'META-INF/container.xml', 'score.musicxml']);
    expect(new TextDecoder().decode((await readEntry(file, all.get('score.musicxml')!, 1e7))!)).toBe(xml);
    expect(all.get('score.musicxml')!.packed).toBeLessThan(xml.length / 2);
    expect(await scoreFromMxl(new Uint8Array(await file.arrayBuffer()))).toBe(xml);
  });
  const deflate = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const zip = async (files: [string, string, boolean][]) => {
    const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255);
    const enc = new TextEncoder();
    const body: number[] = [], dir: number[] = [];
    for (const [name, text, squeeze] of files) {
      const raw = enc.encode(text), data = squeeze ? await deflate(raw) : raw, n = enc.encode(name), at = body.length;
      const common = [...le(squeeze ? 8 : 0, 2), ...le(0, 8), ...le(data.length, 4), ...le(raw.length, 4), ...le(n.length, 2)];
      body.push(...le(0x04034b50, 4), 20, 0, 0, 0, ...common, 0, 0, ...n, ...data);
      dir.push(...le(0x02014b50, 4), 20, 0, 20, 0, 0, 0, ...common, ...le(0, 12), ...le(at, 4), ...n);
    }
    return new Uint8Array([...body, ...dir, ...le(0x06054b50, 4), 0, 0, 0, 0, ...le(files.length, 2), ...le(files.length, 2), ...le(dir.length, 4), ...le(body.length, 4), 0, 0]);
  };
  it('finds the score through the container, or by itself', async () => {
    const container = '<container><rootfiles><rootfile full-path="music/a.xml"/></rootfiles></container>';
    expect(await scoreFromMxl(await zip([['META-INF/container.xml', container, true], ['music/b.xml', '<b/>', true], ['music/a.xml', '<score>é</score>', true]]))).toBe('<score>é</score>');
    expect(await scoreFromMxl(await zip([['x.musicxml', '<score/>', false]]))).toBe('<score/>');
    await expect(scoreFromMxl(await zip([['readme.txt', 'hi', false]]))).rejects.toThrow(/no score/);
    await expect(scoreFromMxl(new Uint8Array(100))).rejects.toThrow(/damaged/);
    const cut = await zip([['x.musicxml', '<score/>'.repeat(50), true]]);
    cut.fill(255, 40, 60);
    await expect(scoreFromMxl(cut)).rejects.toThrow(/damaged/);
  });
});

describe('WAV', () => {
  it('writes a correct header and full-scale samples in both depths', async () => {
    const ch = [new Float32Array([0, 1, -1, 0.5]), new Float32Array(4)];
    const b24 = encodePcm(ch, 0, 4, 24);
    const read24 = (i: number) => { const at = i * 6; const v = b24[at] | (b24[at + 1] << 8) | (b24[at + 2] << 16); return v & 0x800000 ? v - 0x1000000 : v; };
    expect([0, 1, 2, 3].map(read24)).toEqual([0, 8388607, -8388607, 4194304]);
    const b16 = new DataView(encodePcm(ch, 0, 4, 16, () => 0.5).buffer);
    expect([0, 1, 2, 3].map((i) => b16.getInt16(i * 4, true))).toEqual([0, 32767, -32767, 16384]);
    const blob = await encodeWav(ch, 48000, 24);
    const v = new DataView(await blob.arrayBuffer());
    expect(blob.size).toBe(wavBytes(4 / 48000, 48000, 24));
    expect([v.getUint32(4, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint32(28, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([blob.size - 8, 2, 48000, 288000, 24, 24]);
  });
});
