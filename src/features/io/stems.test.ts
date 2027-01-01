// Songs from other programs: ZIP files of stems, tempos in names, and MIDI files that belong together.
import { describe, expect, it } from 'vitest';
import { importMidi } from '../../audio/midiImport';
import { ArchiveWriter, type EntryName } from './archive';
import { joinMidi, openZip, tempoInNames } from './stems';

const zip = async (files: Record<string, string | Uint8Array<ArrayBuffer>>, name = 'Song.zip') => {
  const w = new ArchiveWriter();
  for (const [k, v] of Object.entries(files)) await w.add(k as EntryName, v);
  return new File([w.finish()], name);
};
/** One note as a MIDI file, with a tempo when there is one. */
const midi = (name: string, pitch: number, { ppq = 480, bpm = 0, title = '' } = {}) => {
  const us = bpm ? Math.round(60e6 / bpm) : 0;
  const body = [
    ...(title ? [0, 0xff, 3, title.length, ...new TextEncoder().encode(title)] : []),
    ...(us ? [0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255] : []),
    0, 0x90, pitch, 100, 0x83, 0x60, 0x80, pitch, 0, 0, 0xff, 0x2f, 0,
  ];
  return new File([new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, ppq >> 8, ppq & 255, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body])], name);
};

describe('a ZIP file', () => {
  it('gives its sounds in order and its MIDI files, without what systems leave in it', async () => {
    const got = (await openZip(await zip({ 'Stems/10 Bass.wav': 'b', 'Stems/2 Drums.wav': 'dd', '__MACOSX/Stems/._2 Drums.wav': 'x', 'Stems/.DS_Store': 'x', 'notes.mid': 'm', 'read me.txt': 't' })))!;
    expect(got.sounds.map((s) => [s.name, s.size])).toEqual([['2 Drums.wav', 2], ['10 Bass.wav', 1]]);
    expect(await (await got.sounds[0].open()).text()).toBe('dd');
    expect(got.midi.map((f) => f.name)).toEqual(['notes.mid']);
    expect(got.others).toEqual(['read me.txt']);
  });
  it('is left to the score reader when it is a compressed score', async () => {
    expect(await openZip(await zip({ 'META-INF/container.xml': '<x/>', 'score.xml': '<x/>' }))).toBeNull();
    expect(await openZip(new File(['anything'], 'score.mxl'))).toBeNull();
  });
  it('is refused with a reason when it is damaged, locked, empty of music or not to be trusted', async () => {
    const good = new Uint8Array(await (await zip({ 'a.wav': 'aaaa' })).arrayBuffer());
    const from = good.findIndex((_, i) => good[i] === 0x50 && good[i + 1] === 0x4b && good[i + 2] === 1), change = (at: number, to: number[]) => { const b = good.slice(); b.set(to, at); return new File([b], 'x.zip'); };
    await expect(openZip(new File([good.slice(0, 40)], 'x.zip'))).rejects.toThrow('damaged or was cut short');
    await expect(openZip(change(from + 8, [good[from + 8] | 1]))).rejects.toThrow('locked with a password');
    await expect(openZip(change(from + 46, [...new TextEncoder().encode('/.wav')]))).rejects.toThrow('in a way that can be trusted');
    await expect(openZip(await zip({ 'read me.txt': 't' }))).rejects.toThrow('no sound or MIDI files');
  });
  it('says so when one of its sounds has changed since', async () => {
    const b = new Uint8Array(await (await zip({ 'a.wav': 'aaaa' })).arrayBuffer());
    b[30 + 5] ^= 1;
    await expect((await openZip(new File([b], 'x.zip')))!.sounds[0].open()).rejects.toThrow('damaged in the ZIP file');
  });
  it('is opened when its names are in an old Japanese alphabet', async () => {
    const b = new Uint8Array(await (await zip({ 'xxxx.wav': 'a' })).arrayBuffer()), at = b.findIndex((_, i) => b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 1);
    b.set([0x83, 0x5c, 0x83, 0x8d], at + 46); b.set([0, 0], at + 8);
    expect((await openZip(new File([b], 'x.zip')))!.sounds.map((s) => s.name)).toEqual(['ソロ.wav']);
  });
});

describe('a tempo in the names', () => {
  it.each<[string[], number | null]>([
    [['Drums 92bpm.wav', 'Bass 92 BPM.wav'], 92], [['Song_bpm120_Am.wav'], 120], [['Loop-174-BPM.wav', 'x.wav'], 174], [['a 92.5 bpm.wav'], 92.5],
    [['a 90bpm', 'b 120bpm', 'c 120bpm'], 120], [['Take 120.wav', '808 kick.wav'], null], [['5000bpm.wav', '20 bpm.wav'], null], [['bpmx 120'], null],
  ])('%j gives %s', (names, bpm) => { expect(tempoInNames(names)).toBe(bpm); });
});

describe('MIDI files of one song', () => {
  it('become one song with a track each, named after the files', async () => {
    const joined = (await joinMidi([midi('Lead.mid', 72, { bpm: 92 }), midi('Low.mid', 40, { bpm: 92, title: 'Deep' })]))!;
    const { project } = importMidi(new Uint8Array(await joined.arrayBuffer()), joined.name);
    expect(project.bpm).toBe(92);
    expect(project.tracks.map((t) => t.name)).toEqual(['Lead', 'Deep']);
    expect(project.tracks.map((t) => project.sections.flatMap((s) => s.notes[t.id] ?? []).map((n) => n.pitch))).toEqual([[72], [40]]);
  });
  it('are not put together when they count time differently', async () => {
    expect(await joinMidi([midi('a.mid', 60), midi('b.mid', 60, { ppq: 96 })])).toBeNull();
  });
});
