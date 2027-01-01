import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useShows, useStudio, useUi } from '../../app/studio';
import { renderArrangement, type Arrangement } from '../../audio/arrange';
import { isSmall, nearestKbps, SOUND_FORMATS, SOUND_TYPES, type Kbps, type SoundType } from '../../audio/encode/formats';
import { lossyType, type LossyType } from '../../audio/encode/lossy';
import { mixLevels } from '../../audio/mix';
import { asPlayed } from '../../audio/performance/played';
import { busesThatReact, partMix, partsDiffer, sourcesOf, stemsOf, type StemKind } from '../../audio/stems';
import type { BitDepth } from '../../audio/wav';
import { Seg, Switch } from '../../components/ui';
import { barsUntil, tickOfBar } from '../../music/metre';
import { tempoOf } from '../../music/tempo';
import { getAsset, missingAssets, type AssetInfo } from '../../state/assets';
import { assetsOf } from '../../state/daw';
import { hasTouch } from '../../state/performance';
import { addBand, encodeShare, silentChords, type Project } from '../../state/project';
import { clampLoop } from '../arrange/layout';
import { backupName, fullBackup } from '../projects/backup';
import { ARCHIVE_MAX, tooLargeMessage } from './archive';
import { chordChart } from './chordChart';
import { creditLines, creditsOf, onlyOwn, usesOf, type Credits } from './credits';
import { CEILING, dB, dbText, FIT_PEAK, gainFor, lengthOf, mixFile, overloadNote, playedPeak, renderMix, renderStems, sectionFiles, sectionsOf, soundBytes, stemBytes, tagsOf, withoutSilence, type Aim, type AudioSettings, type Mix } from './exportAudio';
import { sizeLabel } from './importAudioFiles';
import { packLibrary, packSong } from './package';
import { ForVersion4 } from '../projects/ForVersion4';
import { FILE_KINDS, fileName, type FileKind } from './fileNames';
import { chooseDestination, saveFile, saveWork, shareFile, sharesFiles, toDownloads, type Destination, type SaveOutcome } from './saveFile';
import { allSongs, backupJson, songJson } from './songFiles';
import { chosenVoices, chooseVoice, partsOf, silentVoice, type Part as Voice } from './voices';
import './io.css';

type Format = 'wav' | 'stems' | 'midi' | 'musicxml' | 'chart' | 'link' | 'package' | 'song' | 'backup';
/** `simple` marks what is offered when few controls are shown. */
const FORMATS: { id: Format; label: string; hint?: string; simple?: boolean }[] = [
  { id: 'wav', label: 'Audio', simple: true },
  { id: 'stems', label: 'Stems', hint: 'Files in a ZIP' },
  { id: 'midi', label: 'MIDI', hint: '.mid' },
  { id: 'musicxml', label: 'Score', hint: 'MusicXML' },
  { id: 'chart', label: 'Chord chart', hint: 'Text' },
  { id: 'link', label: 'Share link', hint: 'URL', simple: true },
  { id: 'package', label: 'Package', hint: '.stagewrite', simple: true },
  { id: 'song', label: 'Song file', hint: '.json' },
  { id: 'backup', label: 'All songs', hint: 'Backup' },
];

/** Longer links are cut off by some chat and mail apps. */
const LONG_LINK = 8000;
const clock = (seconds: number) => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="io-fact"><dt>{label}</dt><dd>{children}</dd></div>;

type Part = 'song' | 'loop' | 'bars' | 'sections';
/** The whole mix, or the song without its voices, or those alone. */
type Half = 'mix' | 'instrumental' | 'vocals';
const HALF_NAMES: Record<Half, string> = { mix: 'Full mix', instrumental: 'Instrumental', vocals: 'Vocals only' };
/** Loudness that music services and broadcasters bring everything to. */
const TARGETS = [{ lufs: -14, label: '−14 LUFS, most streaming services' }, { lufs: -16, label: '−16 LUFS, Apple Music and podcasts' }, { lufs: -23, label: '−23 LUFS, European broadcast' }];
/** What a mix depends on besides the song. */
const keyOf = (s: AudioSettings, only?: ReadonlySet<string>) => JSON.stringify([s.rate, s.range, s.ring, only ? [...only] : null]);
const HALF_ABOUT: Record<Half, string> = {
  mix: 'The song as you hear it, with the mixer\'s levels, pan and effects. The metronome is left out.',
  instrumental: 'The song without its voices and without their reverb and delay, through the same buses and master.',
  vocals: 'The voices alone, with their effects, reverb and delay, through the same buses and master.',
};
const signed = (v: number) => v.toFixed(1).replace('-', '−');

const ARTIST = 'sw4:artist';
const savedArtist = () => { try { return localStorage.getItem(ARTIST) ?? ''; } catch { return ''; } };
const saveArtist = (name: string) => { try { localStorage.setItem(ARTIST, name); } catch { /* Then it is typed again next time. */ } };
/** A finished render that goes above full scale and is waiting for a decision. */
type Loud = { peak: number; what: string } & ({ kind: 'mix'; mix: Mix } | { kind: 'stems'; blob: Blob });

export function ExportDialog({ arrangement, onClose }: { arrangement: Arrangement; onClose: () => void }) {
  const { api, project: p, flats, spell, toast } = useStudio();
  const [format, setFormat] = useState<Format>('wav');
  /** With few controls the rarer files are one press away. That press is about this window only. */
  const studio = useShows('studio'), [more, setMore] = useState(false), all = studio || more;
  const [rate, setRate] = useState<44100 | 48000>(48000);
  const [bits, setBits] = useState<BitDepth>(24);
  const [part, setPart] = useState<Part>('song');
  const [wish, setWish] = useState<Half>('mix');
  /** What the user said about which tracks are voices. */
  const [chosen, setChosen] = useState(() => chosenVoices(p.id));
  const { metres } = arrangement, barCount = Math.max(1, barsUntil(metres, arrangement.total));
  const [bars, setBars] = useState<[number, number]>([1, barCount]);
  const [ring, setRing] = useState(true);
  const [type, setType] = useState<SoundType>('wav');
  const [kbps, setKbps] = useState<Kbps>(192);
  /** The small kind of file this browser makes. It has to be known before a click, because the file is named there. */
  const [lossy, setLossy] = useState<LossyType | null>(null);
  useEffect(() => { let live = true; void lossyType().then((t) => { if (live) setLossy(t); }); return () => { live = false; }; }, []);
  const offered = SOUND_TYPES.filter((t) => !SOUND_FORMATS[t].browser || t === lossy);
  const [aim, setAim] = useState<Aim>('mix');
  const [target, setTarget] = useState(TARGETS[0].lufs);
  const [artist, setArtist] = useState(savedArtist);
  /** Sections and stems that are not wanted. */
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set());
  const [extras, setExtras] = useState(false);
  /** The last mix that was made, so that measuring it, or a second format, does not render it again. */
  const [last, setLast] = useState<{ key: string; song: Project; mix: Mix } | null>(null);
  const [stemKind, setStemKind] = useState<StemKind>('tracks');
  const [stemFx, setStemFx] = useState(true);
  const [band, setBand] = useState(true);
  /** MIDI with the timing and strength of the performance, in place of the notes as they are written. */
  const [played, setPlayed] = useState(false);
  const [score, setScore] = useState<'musicxml' | 'mxl'>('musicxml');
  /** What the user calls the file. Null until it is changed: the name of the song. */
  const [called, setCalled] = useState<string | null>(null);
  /** 0..1 while something is being made. */
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  /** A finished recording waiting for a tap: phones only open the share sheet straight from one. */
  const [ready, setReady] = useState<{ blob: Blob; suffix: string; kind: FileKind; what: string; after: string } | null>(null);
  const [loud, setLoud] = useState<Loud | null>(null);
  /** Where the file goes, kept while a decision is awaited. */
  const to = useRef<Destination | null>(null);
  const job = useRef<AbortController | null>(null);
  const warning = useRef<HTMLDivElement>(null);
  // On a phone it would be below the edge, under buttons that make no sense without it.
  useEffect(() => { if (loud) warning.current?.scrollIntoView({ block: 'center' }); }, [loud]);
  const letGo = () => { const d = to.current; to.current = null; return d?.discard(); };
  useEffect(() => () => { job.current?.abort(); void letGo(); }, []);
  useEffect(() => { setError(''); setReady(null); setLoud(null); void letGo(); }, [format, type, rate, bits, kbps, part, bars, ring, aim, artist, score, stemKind, stemFx, without, extras, wish, chosen, p]);

  const region = clampLoop(useUi((s) => s.loopRegion), arrangement.total);
  const range = part === 'loop' && region ? region : part === 'bars' ? { start: tickOfBar(metres, bars[0] - 1), end: Math.min(arrangement.total, tickOfBar(metres, bars[1])) } : null;
  const stemsOnly = format === 'stems', sections = useMemo(() => sectionsOf(p, arrangement), [p, arrangement]);
  // Stems are for mixing, so they are never made smaller at the cost of their sound.
  const kind: SoundType = stemsOnly && type !== 'flac' ? 'wav' : type, small = isSmall(kind), fixedRate = SOUND_FORMATS[kind].rate;
  const each = part === 'sections' && !stemsOnly && sections.length > 1, wanted = new Set(sections.filter((x) => !without.has(x.id)).map((x) => x.id));
  const depth: BitDepth = kind === 'flac' && bits === 32 ? 24 : bits;
  const sounds = useSounds(p), recorded = useMemo(() => new Set([...(sounds?.infos ?? [])].filter(([, a]) => a.source === 'recording').map(([id]) => id)), [sounds]);
  const voices = useMemo(() => partsOf(p, arrangement, recorded, chosen), [p, arrangement, recorded, chosen]);
  const halves = useMemo(() => {
    const vocals = new Set(voices.filter((x) => x.voice).map((x) => x.id)), instrumental = new Set(sourcesOf(p, arrangement).map((x) => x.id).filter((id) => !vocals.has(id)));
    return { vocals, instrumental, differ: partsDiffer(p, instrumental, vocals), ducked: Object.entries(p.strips).some(([id, s]) => !vocals.has(id) && s.inserts.some((i) => i.on && i.side && vocals.has(i.side))) };
  }, [p, arrangement, voices]);
  /** Why a half cannot be had, and empty when it can. */
  const hushed = useMemo(() => (halves.vocals.size ? null : silentVoice(p, arrangement, recorded, chosen)), [halves, p, arrangement, recorded, chosen]);
  const noHalf = !halves.vocals.size ? (hushed ? `The voice "${hushed}" is muted or left out by a solo.` : voices.length ? 'No track of this song counts as a voice. Tick one if that is wrong.' : 'This song has no tracks of its own, so there is no voice in it.') : '';
  const allVoice = !halves.instrumental.size;
  const half: Half = stemsOnly || noHalf || (wish === 'instrumental' && allVoice) ? 'mix' : wish, only = half === 'mix' ? undefined : halves[half];
  const level = nearestKbps(kind, kbps);
  const settings: AudioSettings = { type: kind, rate: fixedRate ?? rate, bits: depth, kbps: level, range, ring: ring || each, artist };
  const { music, tail } = lengthOf(p, arrangement, settings), seconds = music + tail;
  const mixKey = keyOf(settings, only);
  const measured = last && last.song === p && last.key === mixKey && last.mix.pcm[0]?.length ? last.mix : null;
  const reach = measured && gainFor(measured, aim);

  /** The song as the file names it: a half says which one it is. */
  const titled = half === 'mix' ? p : { ...p, name: `${p.name} (${HALF_NAMES[half]})` };
  const levels = useMemo(() => (only ? partMix(p, only).mix : mixLevels(p)), [p, only]);
  const credits = useMemo(() => creditsOf(p, arrangement, sounds?.infos, levels), [p, arrangement, sounds, levels]);
  const absent = useMemo(() => (sounds?.gone.size ? [...new Set(usesOf(p, arrangement, levels).filter((u) => sounds.gone.has(u.asset)).map((u) => u.name))] : []), [p, arrangement, sounds, levels]);
  const files = useMemo(() => assetsOf(p).size, [p]);
  const songs = useMemo(() => (format === 'backup' ? allSongs(p) : []), [format, p]);
  const songsWithSound = useMemo(() => songs.filter((s) => assetsOf(s).size).length, [songs]);
  const [withSound, setWithSound] = useState(true);
  const stems = useMemo(() => (format === 'stems' ? stemsOf(p, arrangement, stemKind, stemFx) : []), [format, p, arrangement, stemKind, stemFx]);
  const stemCount = stems.filter((x) => !without.has(x.id)).length;
  const reacting = useMemo(() => busesThatReact(p), [p]);
  const link = useMemo(() => (format === 'link' ? `${location.origin}${location.pathname}#s=${encodeShare(p)}` : ''), [format, p]);
  const chart = useMemo(() => (format === 'chart' ? chordChart(p, flats, spell) : ''), [format, p, flats, spell]);
  const muted = [...p.tracks.filter((t) => t.mute).map((t) => t.name), ...p.buses.filter((b) => b.mute).map((b) => b.name), ...(['chords', 'bass', 'drums'] as const).filter((c) => p.playback.mute[c])].length > 0;
  const soloed = p.tracks.some((t) => t.solo) || p.buses.some((b) => b.solo) || Object.values(p.playback.solo).some(Boolean);
  const pack = usePackageFacts(p, format === 'package');

  const finish = (outcome: SaveOutcome, what: string, after = '') => {
    if (outcome === 'cancelled') return;
    toast(`${what} ${outcome}${after}`);
    onClose();
  };
  const deliver = async (blob: Blob, suffix: string, kind: FileKind, what: string, after = '') => {
    const d = to.current;
    to.current = null;
    if (d) finish(await d.write(blob), what, after); else setReady({ blob, suffix, kind, what, after });
  };
  /** Do something slow with progress and Cancel. */
  const work = async <T,>(fn: (w: { signal: AbortSignal; onProgress: (x: number) => void }) => Promise<T>): Promise<T> => {
    const control = new AbortController();
    job.current = control;
    setProgress(0);
    try { return await fn({ signal: control.signal, onProgress: setProgress }); } finally { setProgress(null); }
  };
  /** The save dialog has to come before the work: browsers refuse to open it later on. False when the user backs out. */
  const place = async (suffix: string, kind: FileKind) => {
    const file = named(kind, suffix);
    await letGo();
    if (sharesFiles(file, kind)) return true;
    to.current = await chooseDestination(file, kind);
    return to.current !== null;
  };
  /** What the finished file measures. */
  const levelNote = (mix: Mix, gain: number, s: AudioSettings, missing: number) => {
    if (!mix.peak) return '. It is silent';
    if (mix.peak * gain > 1.0001 && s.type === 'wav' && s.bits === 32) return `. Its loudest point is ${dbText(mix.peak * gain)} above full scale`;
    return `. ${Number.isFinite(mix.integrated) ? `Loudness ${signed(mix.integrated + dB(gain))} LUFS, true` : 'True'} peak ${signed(mix.truePeak + dB(gain))} dB${missing > 0.1 ? `. ${missing.toFixed(1)} LU short of the target` : ''}`;
  };
  const mixOf = async (s: AudioSettings, of?: ReadonlySet<string>) => {
    if (measured && keyOf(s, of) === mixKey) return measured;
    setLast(null);
    const mix = await work((w) => renderMix(p, arrangement, s, w, of));
    setLast({ key: keyOf(s, of), song: p, mix });
    return mix;
  };

  const zipped = each && wanted.size > 1;
  const { kind: fileKind, suffix, own = p.name } = ((): { kind: FileKind; suffix: string; own?: string } => {
    switch (format) {
      case 'stems': return { kind: FILE_KINDS.zip, suffix: ' - Stems' };
      case 'midi': return { kind: FILE_KINDS.midi, suffix: '' };
      case 'musicxml': return { kind: FILE_KINDS[score], suffix: '' };
      case 'chart': return { kind: FILE_KINDS.chart, suffix: ' - Chords' };
      case 'package': return { kind: FILE_KINDS.package, suffix: '' };
      case 'song': return { kind: FILE_KINDS.json, suffix: '' };
      case 'backup': return { kind: songsWithSound && withSound ? FILE_KINDS.package : FILE_KINDS.json, suffix: '', own: backupName() };
      default: return { kind: zipped ? FILE_KINDS.zip : FILE_KINDS[kind], suffix: `${half === 'vocals' ? ' (Vocals)' : half === 'instrumental' ? ' (Instrumental)' : ''}${zipped ? ' - Sections' : ''}` };
    }
  })();
  const named = (as: FileKind, of = '', or = p.name) => fileName(called?.trim() || or, as, of), file = named(fileKind, suffix, own);
  const saveMix = (mix: Mix, s: AudioSettings, gain: number, missing = 0) => work(async (w) => {
    if (each) {
      const r = await sectionFiles(mix, titled, arrangement, s, wanted, gain, w);
      return deliver(r.blob, suffix, fileKind, many(r.count, 'section'), `${levelNote(mix, gain, s, missing)}${overloadNote(r.peak, s.type ?? 'wav')}`);
    }
    const blob = await mixFile(mix, s, gain, w, tagsOf(titled, arrangement, s)), over = overloadNote(await playedPeak(blob, s), s.type ?? 'wav');
    await deliver(blob, suffix, fileKind, half === 'mix' ? 'Audio' : half === 'vocals' ? 'Vocals' : 'Instrumental', `${levelNote(mix, gain, s, missing)}${over}`);
  });
  const exportMix = async () => {
    if (!await place(suffix, fileKind)) return;
    const mix = await mixOf(settings, only), { gain, missing } = gainFor(mix, aim);
    if (mix.peak * gain > 1 && !(kind === 'wav' && depth === 32)) { setLoud({ kind: 'mix', mix, peak: mix.peak, what: 'The mix' }); return; }
    await saveMix(mix, settings, gain, missing);
  };
  const exportStems = async (s = settings, gain = 1, again = false) => {
    if (!again && !await place(suffix, fileKind)) return;
    const r = await work((w) => renderStems(p, arrangement, { ...s, kind: stemKind, effects: stemFx, gain, without, extras }, w));
    if (r.loud.length && s.bits !== 32) setLoud({ kind: 'stems', blob: r.blob, peak: r.peak, what: r.loud.length === 1 ? `The stem "${r.loud[0]}"` : `${r.loud.length} stems` });
    else await deliver(r.blob, suffix, fileKind, many(r.count, 'stem'));
  };
  const measure = async () => { await mixOf(settings, only); };

  /** A small file of the whole song in one step, at a level that no player distorts. */
  // M4A is made by the browser at once. MP3 has to fetch its encoder first, but works in every browser.
  const shareType: SoundType = offered.includes('m4a') ? 'm4a' : 'mp3';
  const share = async () => {
    const s: AudioSettings = { type: shareType, rate: 48000, bits: 16, kbps: 192, range: null, ring: true, artist }, as = FILE_KINDS[shareType];
    await letGo();
    if (!sharesFiles(named(as), as)) to.current = toDownloads(named(as), as);
    const mix = await mixOf(s), gain = Math.min(1, gainFor(mix, 'peak').gain);
    const heard = withoutSilence(mix, s.rate, lengthOf(p, arrangement, s).music);
    await work(async (w) => {
      const blob = await mixFile(heard, s, gain, w, tagsOf(p, arrangement, s)), over = overloadNote(await playedPeak(blob, s), shareType);
      await deliver(blob, '', as, 'Song', over || (gain < 0.999 ? `, turned down ${dbText(gain)} so that no player distorts it` : ''));
    });
  };

  /** Run an export, and show what went wrong. */
  const attempt = async (fn: () => Promise<void>) => {
    setError('');
    try { await fn(); } catch (e) {
      await letGo();
      setLoud(null);
      if ((e as Error)?.name !== 'AbortError') setError((e as Error)?.message || 'The export failed. Try again.');
    }
  };
  const decide = (how: 'down' | 'float' | 'clip') => {
    const x = loud;
    if (!x) return;
    setLoud(null);
    void attempt(async () => {
      if (x.kind === 'mix') await saveMix(x.mix, how === 'float' ? { ...settings, bits: 32 } : settings, how === 'down' ? FIT_PEAK / x.peak : 1);
      else if (how === 'clip') await deliver(x.blob, suffix, fileKind, 'Stems');
      else await exportStems(how === 'float' ? { ...settings, bits: 32 } : settings, how === 'down' ? FIT_PEAK / x.peak : 1, true);
    });
  };

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); } catch { throw new Error('This browser does not allow copying here. Select the text and copy it yourself.'); }
    toast(`${what} copied`);
  };

  const run = async () => {
    switch (format) {
      case 'wav': return exportMix();
      case 'stems': return exportStems();
      case 'midi': {
        const { buildMidi } = await import('../../audio/midi');
        return finish(await saveFile(buildMidi(played && p.performance ? asPlayed(renderArrangement(p), tempoOf(p)) : renderArrangement(p), p, { band }), file, fileKind), 'MIDI file');
      }
      case 'musicxml': {
        const [{ toMusicXml }, { toMxl }] = await Promise.all([import('./musicxmlBridge'), import('./mxl')]), xml = await toMusicXml(p);
        return finish(await saveFile(score === 'mxl' ? await toMxl(xml) : xml, file, fileKind), 'Score');
      }
      case 'chart': return finish(await saveFile(chart, file, fileKind), 'Chord chart');
      case 'link': await copy(link, 'Link'); return onClose();
      case 'package': return finish(await saveWork(file, fileKind, () => work((w) => packSong(p, w).then((r) => r.blob))), 'Package');
      case 'song': return finish(await saveFile(songJson(p), file, fileKind), 'Song file');
      case 'backup':
        if (songsWithSound && withSound) {
          let missing = 0;
          const outcome = await saveWork(file, fileKind, () => work(async (w) => { const r = await packLibrary((await fullBackup(p)).json, w); missing = r.missing.length; return r.blob; }));
          return finish(outcome, 'Backup', missing ? `, without ${missing} sound file${missing === 1 ? '' : 's'} that ${missing === 1 ? 'is' : 'are'} not on this device` : '');
        }
        return finish(await saveFile(backupJson(songs), file, fileKind), 'Backup');
    }
  };

  const sound = arrangement.notes.length > 0 || (arrangement.clips?.length ?? 0) > 0;
  const nothing = arrangement.notes.length === 0;
  const silentMidi = !band && !p.sections.some((s) => Object.values(s.notes).some((n) => n.length)) && !p.blocks.length;
  const audio = format === 'wav' || format === 'stems';
  const bytes = format === 'stems' ? stemBytes(stemCount + (extras ? 1 : 0), seconds, settings) : soundBytes(seconds, settings);
  const unplayed = audio && !sound && silentChords(p);
  const blocked = unplayed ? 'No track plays the chords of this song.' : audio && !sound ? 'This song has no notes, chords or recordings yet.'
    : audio && music <= 0 ? 'Choose at least one bar.'
      : format === 'stems' && !stems.length ? 'Nothing would be heard: every part is muted.'
        : (stemsOnly && !stemCount) || (each && !wanted.size) ? 'Tick at least one file.'
        : format === 'stems' && kind === 'wav' && bytes > ARCHIVE_MAX ? `${tooLargeMessage(bytes)} Export a shorter part, or fewer bits.`
          : format === 'midi' && (nothing || silentMidi) ? (nothing ? (files ? 'This song has recordings only, and MIDI cannot carry those. Export audio instead.' : 'This song has no notes or chords yet.') : 'The tracks hold no notes yet. Include the band, or write something first.')
            : format === 'chart' && !p.sections.some((s) => s.chords.length) ? 'This song has no chords yet.'
              : format === 'package' && pack && pack.size > ARCHIVE_MAX ? tooLargeMessage(pack.size)
                : format === 'backup' && !songs.length ? 'There are no saved songs yet.' : '';
  const busy = progress !== null;
  const recordings = files > 0 ? `This song uses ${many(files, 'sound file')}, which` : '';

  return (
    <div className="io-export">
      <div className="io-share">
        <p>{`A small ${SOUND_FORMATS[shareType].label} file of the whole song, ready to send.`}</p>
        <button type="button" className="btn" disabled={busy || !!loud || !!ready || !sound} onClick={() => { void attempt(share); }}>Share song</button>
      </div>
      <div className="io-side">
        <div className="io-formats" role="radiogroup" aria-label="Format">
          {FORMATS.filter((f) => all || f.simple || f.id === format).map((f) => (
            <label key={f.id}>
              <input type="radio" name="export-format" value={f.id} checked={format === f.id} disabled={busy} onChange={() => setFormat(f.id)} />
              <span>{f.label}</span><small>{f.id === 'wav' ? offered.map((t) => SOUND_FORMATS[t].label).join(', ') : f.hint}</small>
            </label>
          ))}
        </div>
        {!all && <button type="button" className="btn ghost" title="Stems, MIDI, a score, a chord chart, a song file and a backup of all songs" onClick={(e) => { const list = e.currentTarget.previousElementSibling; setMore(true); list?.querySelector<HTMLElement>(':checked')?.focus(); }}>More formats</button>}
      </div>

      <fieldset className="io-options" disabled={busy || !!loud} aria-label="Options">
        {format !== 'link' && <NameField value={called} own={own} ending={`${suffix}${fileKind.extension}`} file={file} onChange={setCalled} />}
        {audio && (
          <>
            <p>{format === 'wav' ? HALF_ABOUT[half] : 'One file for each part, for mixing somewhere else. All of them start together and are equally long, so they line up.'}</p>
            {absent.length > 0 && <p className="io-note">{absent.length === 1 ? 'A sound file is' : 'Sound files are'} not on this device: {listed(absent)}. Import {absent.length === 1 ? 'it' : 'them'} again, or mute what plays {absent.length === 1 ? 'it' : 'them'}, before you export.</p>}
            {format === 'stems' && (
              <>
                <div className="io-row"><span>Files</span><Seg label="Files" value={stemKind} onChange={setStemKind} options={[{ value: 'tracks', label: 'Every track' }, { value: 'buses', label: 'Every bus' }]} /></div>
                {stemKind === 'tracks' && <Switch checked={stemFx} onChange={setStemFx} label="With effects" desc={stemFx ? 'Effects, sends and buses are in each file' : 'Only level, pan and automation of them'} />}
              </>
            )}
            {format === 'wav' && sound && (
              <>
                <div className="io-row"><span>Mix</span><Seg label="Mix" value={half} onChange={setWish} options={(['mix', 'instrumental', 'vocals'] as const).map((value) => ({ value, label: HALF_NAMES[value], disabled: value !== 'mix' && (!!noHalf || (value === 'instrumental' && allVoice)) }))} /></div>
                {(noHalf || allVoice) && <p className="io-hint">{noHalf || 'Every part of this song counts as a voice, so there is no instrumental.'}</p>}
                {voices.length > 0 && <Voices parts={voices} onChange={(id, voice) => setChosen(chooseVoice(p.id, id, voice))} />}
              </>
            )}
            <div className="io-row"><span>Part</span><Seg label="Part" value={(part === 'loop' && !region) || (part === 'sections' && !each) ? 'song' : part} onChange={setPart} options={[{ value: 'song', label: 'Whole song' }, ...(region ? [{ value: 'loop' as const, label: 'Loop region' }] : []), { value: 'bars', label: 'Bars' }, ...(!stemsOnly && sections.length > 1 ? [{ value: 'sections' as const, label: 'Each section' }] : [])]} /></div>
            {each && <Checks label="Sections" items={sections} without={without} onChange={setWithout} />}
            {part === 'bars' && (
              <div className="io-row"><span>Bars</span>
                <span className="io-bars"><BarField label="From bar" value={bars[0]} max={barCount} onChange={(v) => setBars(([, b]) => [v, Math.max(v, b)])} /> to <BarField label="To bar" value={bars[1]} max={barCount} onChange={(v) => setBars(([a]) => [Math.min(a, v), v])} /></span>
              </div>
            )}
            {!each && <div className="io-row"><span>End</span><Seg label="End" value={ring ? 'ring' : 'cut'} onChange={(v) => setRing(v === 'ring')} options={[{ value: 'ring', label: 'Ring out' }, { value: 'cut', label: 'On the bar line' }]} /></div>}
            <div className="io-row"><span>File type</span><Seg label="File type" value={kind} onChange={setType} options={offered.filter((t) => !stemsOnly || !isSmall(t)).map((value) => ({ value, label: SOUND_FORMATS[value].label }))} /></div>
            {!fixedRate && <div className="io-row"><span>Sample rate</span><Seg label="Sample rate" value={rate} onChange={setRate} options={[{ value: 44100, label: '44.1 kHz' }, { value: 48000, label: '48 kHz' }]} /></div>}
            {small ? <div className="io-row"><span>Quality</span><Seg label="Quality" value={level} onChange={setKbps} options={SOUND_FORMATS[kind].kbps.map((value) => ({ value, label: `${value} kbps` }))} /></div>
              : <div className="io-row"><span>Bit depth</span><Seg label="Bit depth" value={depth} onChange={setBits} options={[{ value: 16, label: '16-bit' }, { value: 24, label: '24-bit' }, ...(kind === 'wav' ? [{ value: 32 as const, label: '32-bit float' }] : [])]} /></div>}
            {format === 'wav' && (
              <>
                <div className="io-row"><span>Level</span><Seg label="Level" value={typeof aim === 'number' ? 'loudness' : aim} onChange={(v) => setAim(v === 'loudness' ? target : v)} options={[{ value: 'mix', label: 'As mixed' }, { value: 'peak', label: `Peak ${CEILING.toString().replace('-', '−')} dB` }, { value: 'loudness', label: 'Loudness' }]} /></div>
                {typeof aim === 'number' && <div className="io-row"><span>Target</span><select className="select" aria-label="Target" value={target} onChange={(e) => { setTarget(Number(e.target.value)); setAim(Number(e.target.value)); }}>{TARGETS.map((t) => <option key={t.lufs} value={t.lufs}>{t.label}</option>)}</select></div>}
              </>
            )}
            <label className="io-row"><span>Artist</span><input className="input" value={artist} maxLength={120} placeholder="Optional" autoComplete="off" onChange={(e) => { setArtist(e.target.value); saveArtist(e.target.value); }} /></label>
            {stemsOnly && <Switch checked={extras} onChange={setExtras} label="Add the mix and a MIDI file" desc="The finished song and its notes, beside the stems" />}
            {stemsOnly && stems.length > 1 && <details className="io-choose"><summary>{stemCount === stems.length ? `All ${stems.length} parts` : `${stemCount} of ${stems.length} parts`}</summary><Checks label="Parts" items={stems} without={without} onChange={setWithout} /></details>}
            <dl>
              <Fact label="Length">{clock(music)}{tail ? `, then ${Math.round(tail) === 1 ? '1 second' : `${Math.round(tail)} seconds`} to ring out` : ', ending on the bar line'}</Fact>
              <Fact label="Size">{format === 'stems' ? `${many(stemCount + (extras ? 1 : 0), 'file')}, ${sizeLabel(bytes)} together` : sizeLabel(bytes)}{kind === 'flac' ? ' at most, and usually about half' : ''}</Fact>
              {format === 'wav' && (
                <Fact label="Loudness">{!measured ? <button type="button" className="io-inline" disabled={!!blocked} onClick={() => { void attempt(measure); }}>Measure it</button>
                  : !measured.peak ? 'Silent' : <>{Number.isFinite(measured.integrated) ? `${signed(measured.integrated)} LUFS, true` : 'Too short to tell. True'} peak {signed(measured.truePeak)} dB{reach && aim !== 'mix' ? `. The file: ${signed(measured.integrated + dB(reach.gain))} LUFS, true peak ${signed(measured.truePeak + dB(reach.gain))} dB` : ''}</>}</Fact>
              )}
              {half !== 'mix' && <Fact label="Sum">{sumOf(halves.differ, p.master.style === 'classic', aim !== 'mix')}{halves.ducked && ' What ducks under the voice does so in the instrumental too.'}</Fact>}
              {!small && depth === 16 && <Fact label="Dither">Triangular, so quiet endings stay smooth</Fact>}
              {each && <Fact label="Joined">One after another the files are the whole song. A note that rings past its section goes on in the next file.</Fact>}
              {(muted || soloed) && <Fact label="Mixer">{soloed ? 'Only soloed parts are included' : 'Muted parts are left out'}</Fact>}
              {format === 'stems' && <Fact label="Master">Its level is in the stems. {p.master.style === 'classic' ? 'The glue and limiter of the classic master are' : 'Effects on the master are'} not, because they answer to the whole mix.</Fact>}
              {format === 'stems' && <Fact label="Sum">{stemCount < stems.length ? 'Some parts are left out, so the files are not the whole song.' : stemKind === 'tracks' && !stemFx ? 'Without effects, the files do not add up to the mix.'
                : stemKind === 'tracks' && reacting.length ? `Close to the mix, but not the same: ${reacting.join(', ')} ${reacting.length === 1 ? 'has' : 'have'} effects that react to all parts at once. Stems of every bus do add up.`
                  : `Added together they are the mix before the master's effects.${stems.some((s) => s.inside) ? ' Buses inside other buses are in a folder of their own; leave those out.' : ''}`}</Fact>}
            </dl>
            {format === 'wav' && aim === 'mix' && measured && measured.peak <= 1 && measured.truePeak > 0 && <p className="io-note">The wave goes {signed(measured.truePeak)} dB over full level between its samples. Some players and small files distort that. <button type="button" className="io-inline" onClick={() => setAim('peak')}>Keep the peak at {CEILING.toString().replace('-', '−')} dB</button></p>}
            {format === 'wav' && aim === 'mix' && measured && measured.peak > 1 && !(kind === 'wav' && depth === 32) && <p className="io-note">{many(measured.over, 'sample')} {measured.over === 1 ? 'is' : 'are'} over full level, up to {dbText(measured.peak)}, and would be cut off. <button type="button" className="io-inline" onClick={() => setAim('peak')}>Keep the peak at {CEILING.toString().replace('-', '−')} dB</button></p>}
            {sounds && sound && <Licences credits={credits} onCopy={() => { void copy(creditLines(credits), 'Credits').catch((e: Error) => setError(e.message)); }} />}
            {format === 'wav' && typeof aim === 'number' && (reach && reach.missing > 0.1
              ? <p className="io-note">{reach.missing.toFixed(1)} LU short of the target: the peaks are at the ceiling of {CEILING.toString().replace('-', '−')} dB. {p.strips.master?.inserts.some((i) => i.type === 'limiter' && i.on) ? 'Raise the limiter on the master' : 'A limiter on the master'}, under Mastering, {p.strips.master?.inserts.some((i) => i.type === 'limiter' && i.on) ? 'to make' : 'makes'} room for more.</p>
              : <p className="io-hint">Only the level is changed, never past a true peak of {CEILING.toString().replace('-', '−')} dB.</p>)}
          </>
        )}
        {format === 'midi' && (
          <>
            <p>Notes, instruments, tempo, metre, section names and markers, for any music software. Muted parts are included.</p>
            <Switch checked={band} onChange={setBand} label="Include the band" desc="Chords, bass and drums as separate tracks" />
            {p.performance && <Switch checked={played} onChange={setPlayed} label="As played" desc={played ? 'Notes fall where the performance puts them, with its strength, length and pedal' : 'Notes are as you wrote them, without the performance'} />}
            {files > 0 && !blocked && <p className="io-note">{recordings} MIDI cannot carry. They are left out, and so are effects.</p>}
          </>
        )}
        {format === 'musicxml' && <><p>Written tracks and chord symbols as notation, for MuseScore, Dorico, Sibelius and Finale. The band's own parts are not notated.</p>
          <div className="io-row"><span>File type</span><Seg label="File type" value={score} onChange={setScore} options={[{ value: 'musicxml', label: 'MusicXML' }, { value: 'mxl', label: 'Compressed (.mxl)' }]} /></div>{files > 0 && <p className="io-note">{recordings} a score cannot carry. They are left out.</p>}</>}
        {format === 'chart' && (blocked ? <p>Chords by bar and section, as plain text.</p> : <><pre className="io-chart" tabIndex={0} aria-label="Preview">{chart}</pre>
          <button type="button" className="btn io-copy" onClick={() => { void copy(chart, 'Chord chart').catch((e: Error) => setError(e.message)); }}>Copy text</button></>)}
        {format === 'link' && (
          <>
            <p>Anybody with the link can open their own copy. The song is inside the link itself; nothing is uploaded. Band levels, drum edits and lyrics past 2,000 characters are not included.</p>
            {p.sections.some((s) => Object.values(s.notes).some((l) => l.some(hasTouch))) && <p className="io-note">What you set for how single notes are played is not in the link either. The performance decides it in the copy. <button type="button" className="io-inline" onClick={() => setFormat('song')}>Send a song file instead</button></p>}
            <input className="input mono" readOnly value={link} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
            {(files > 0 || p.tracks.some((t) => t.kind === 'audio')) && <p className="io-note">A link cannot carry sound: audio tracks are left out. <button type="button" className="io-inline" onClick={() => setFormat('package')}>Send a package instead</button></p>}
            {link.length > LONG_LINK && <p className="io-note">This link is {link.length.toLocaleString('en-GB')} characters long. Many mail and chat apps cut links like this short. Send a song file instead. <button type="button" className="io-inline" onClick={() => setFormat('song')}>Use a song file</button></p>}
          </>
        )}
        {format === 'package' && (
          <>
            <p>The song with every sound it uses, in one file, for another device or another person. Open it with Import.</p>
            <dl>
              <Fact label="Sounds">{!pack ? 'Counting' : pack.count ? many(pack.count, 'file') : 'None. A song file would do as well'}</Fact>
              {pack && <Fact label="Size">{sizeLabel(pack.size)}</Fact>}
            </dl>
            {pack && pack.missing > 0 && <p className="io-note">{many(pack.missing, 'sound file')} of this song {pack.missing === 1 ? 'is' : 'are'} not on this device, so the package will be without {pack.missing === 1 ? 'it' : 'them'}. It names what is missing.</p>}
          </>
        )}
        {format === 'song' && <><p>{files ? 'The song without its sound' : 'Everything in this song'}, for another device or another person. Open it with Import.</p>
          {files > 0 && <p className="io-note">{recordings} are not in a song file. On another device those clips would be silent. <button type="button" className="io-inline" onClick={() => setFormat('package')}>Export a package instead</button></p>}</>}
        {(format === 'package' || format === 'song') && <ForVersion4 song={p} />}
        {format === 'backup' && (
          <>
            <p>Every song on this device in one file. Version history is not included.</p>
            {songsWithSound > 0 && <Switch checked={withSound} onChange={setWithSound} label="With sound files" desc="Every recording and import on this device, too" />}
            <dl><Fact label="Songs">{songs.length}</Fact></dl>
            {songsWithSound > 0 && !withSound && <p className="io-note">{songsWithSound === 1 ? 'One song uses' : `${songsWithSound} songs use`} sound files, and this backup does not contain them.</p>}
          </>
        )}
        {loud && (
          <div className="io-note" role="alert" ref={warning}>
            <p>{loud.what} {loud.kind === 'stems' && !loud.what.startsWith('The') ? 'go' : 'goes'} {dbText(loud.peak)} above full scale{loud.kind === 'mix' ? `, at ${loud.mix.over.toLocaleString('en-GB')} samples` : ''}. {small ? `${SOUND_FORMATS[kind].label} files` : `A ${depth}-bit file`} cannot hold that: the peaks would be cut off, which can be heard as distortion.</p>
          </div>
        )}
        {error && <p role="alert" className="field-error">{error}</p>}
      </fieldset>

      <footer className="dialog-foot">
        {busy ? (
          <>
            <progress className="io-progress" max={1} value={progress} aria-label={audio ? 'Rendering audio' : 'Collecting files'} />
            <span className="mono io-percent">{Math.round(progress * 100)}%</span>
            <button type="button" className="btn" onClick={() => job.current?.abort()}>Cancel</button>
          </>
        ) : loud ? (
          <>
            <button type="button" className="btn ghost" onClick={() => { setLoud(null); void letGo(); }}>Cancel</button>
            <span className="io-ready" />
            <button type="button" className="btn" onClick={() => decide('clip')}>Save anyway</button>
            {kind === 'wav' && <button type="button" className="btn" onClick={() => decide('float')}>Use 32-bit float</button>}
            <button type="button" className="btn primary" onClick={() => decide('down')}>Turn down {(dB(loud.peak / FIT_PEAK)).toFixed(1)} dB</button>
          </>
        ) : ready ? (
          <>
            <span className="io-ready" role="status">Your audio is ready, {sizeLabel(ready.blob.size)}{ready.after}.</span>
            <button type="button" className="btn primary" onClick={() => { void shareFile(ready.blob, named(ready.kind, ready.suffix), ready.kind).then((r) => finish(r, ready.what)); }}>Save or share</button>
          </>
        ) : <>{blocked && <span className="io-ready">{blocked}{unplayed && <> <button type="button" className="io-inline" onClick={() => api.update((q) => addBand(q, 'chords'))}>Play them</button></>}</span>}<button type="button" className="btn primary" disabled={!!blocked} onClick={() => { void attempt(run); }}>{format === 'link' ? 'Copy link' : 'Export'}</button></>}
      </footer>
    </div>
  );
}

/** What the file is called. Its ending is not for typing: without the right one, no program knows what the file is. */
function NameField({ value, own, ending, file, onChange }: { value: string | null; own: string; ending: string; file: string; onChange: (name: string) => void }) {
  const plain = `${value?.trim() || own}${ending}` === file;
  return (
    <>
      <div className="io-row"><label htmlFor="io-name">File name</label>
        <span className="io-name"><input id="io-name" className="input" value={value ?? own} placeholder={own} maxLength={200} autoComplete="off" spellCheck={false} aria-describedby={plain ? 'io-ending' : 'io-ending io-called'} onChange={(e) => onChange(e.target.value)} /><span id="io-ending">{ending}</span></span>
      </div>
      {!plain && <p id="io-called" className="io-hint">The file will be called "{file}".</p>}
    </>
  );
}
/** At most a few names in a sentence. */
const listed = (names: readonly string[], most = 4) => names.slice(0, most).map((n) => `"${n}"`).join(', ') + (names.length > most ? ` and ${names.length - most} more` : '');
/** Whether the instrumental and the vocals are the whole song again when played together. */
function sumOf(differ: ReturnType<typeof partsDiffer>, classic: boolean, ownLevel: boolean): string {
  const why = [
    ...(differ.master ? [classic ? 'the glue and limiter of the master answer to less sound in each' : 'effects on the master answer to less sound in each'] : []),
    ...(differ.buses.length ? [`${differ.buses.join(', ')} ${differ.buses.length === 1 ? 'has' : 'have'} effects that react to all parts at once`] : []),
    ...(ownLevel ? ['each file gets a level of its own'] : []),
  ];
  return why.length ? `The instrumental and the vocals together are close to the full mix, but not the same: ${why.join(', and ')}.` : 'The instrumental and the vocals together are the full mix.';
}
/** Which tracks count as voices. A tick is remembered in this browser. */
function Voices({ parts, onChange }: { parts: readonly Voice[]; onChange: (id: string, voice: boolean | null) => void }) {
  const voices = parts.filter((x) => x.voice), own = parts.filter((x) => x.chosen);
  return (
    <details className="io-choose">
      <summary>{voices.length ? `Voices: ${voices.map((x) => x.name).slice(0, 3).join(', ')}${voices.length > 3 ? ` and ${voices.length - 3} more` : ''}` : 'Voices: none'}</summary>
      <div className="io-checks" role="group" aria-label="Voices">
        {parts.map((x) => <label key={x.id}><input type="checkbox" checked={x.voice} onChange={(e) => onChange(x.id, e.target.checked)} /><span>{x.name}</span><small>{x.why}</small></label>)}
      </div>
      <p className="io-hint">The app guesses from names, effects and recordings. Your ticks are remembered in this browser.{own.length > 0 && <> <button type="button" className="io-inline" onClick={() => own.forEach((x) => onChange(x.id, null))}>Guess again</button></>}</p>
    </details>
  );
}
/** Where the sounds come from, as far as the app knows. */
function Licences({ credits: c, onCopy }: { credits: Credits; onCopy: () => void }) {
  if (onlyOwn(c)) return <p className="io-hint">Every sound in this is made by the app itself. There are no recordings by others in it.</p>;
  const lines = creditLines(c), asked = c.bundled.filter((b) => b.line), unknown = c.imported.length + c.bounced.length;
  const says = [...(asked.length ? [many(asked.length, 'credit') + ' suggested'] : []), ...(unknown ? [`${many(unknown, 'sound')} the app cannot check`] : [])].join(', ') || 'no credit asked for';
  return (
    <details className="io-choose io-licences">
      <summary>Where the sounds are from: {says}</summary>
      <div>
        {c.bundled.map((b) => <p key={b.id}><b>{b.parts.join(', ')}</b>. {b.about}</p>)}
        {lines && <><pre className="io-chart" tabIndex={0} aria-label="Credits">{lines}</pre><button type="button" className="btn io-copy" onClick={onCopy}>Copy credits</button></>}
        {c.imported.length > 0 && <p><b>From outside</b>: {listed(c.imported, 12)}. The app cannot check the licence of these.</p>}
        {c.bounced.length > 0 && <p><b>Mixed down here</b>: {listed(c.bounced, 12)}. The app no longer knows which sounds are in these, so it cannot check their licence.</p>}
        {c.recorded.length > 0 && <p><b>Recorded here</b>: {listed(c.recorded, 12)}.</p>}
        <p className="io-hint">These are facts about the recordings, not legal advice.</p>
      </div>
    </details>
  );
}
/** The sound files of a song: what is known about them, and which are not on this device. Null while it is looked up. */
function useSounds(p: Project): { infos: ReadonlyMap<string, AssetInfo>; gone: ReadonlySet<string> } | null {
  const [found, setFound] = useState<{ infos: ReadonlyMap<string, AssetInfo>; gone: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const ids = [...assetsOf(p)], [gone, infos] = await Promise.all([missingAssets(ids), Promise.all(ids.map((id) => getAsset(id)))]);
      if (live) setFound({ infos: new Map(infos.flatMap((a) => (a ? [[a.id, a] as const] : []))), gone: new Set(gone) });
      // Without the store every file counts as one from outside, which is the careful answer.
    })().catch(() => { if (live) setFound({ infos: new Map(), gone: new Set() }); });
    return () => { live = false; };
  }, [p]);
  return found;
}
/** Which of several files to make. */
function Checks({ label, items, without, onChange }: { label: string; items: readonly { id: string; name: string }[]; without: ReadonlySet<string>; onChange: (without: ReadonlySet<string>) => void }) {
  return (
    <div className="io-checks" role="group" aria-label={label}>
      {items.map((x, i) => (
        <label key={x.id}><input type="checkbox" checked={!without.has(x.id)} onChange={(e) => { const n = new Set(without); if (e.target.checked) n.delete(x.id); else n.add(x.id); onChange(n); }} /><span className="mono">{i + 1}</span><span>{x.name}</span></label>
      ))}
    </div>
  );
}

/** A bar number that may be empty while it is being typed. */
function BarField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input className="input mono" type="number" inputMode="numeric" min={1} max={max} aria-label={label} value={text ?? value}
      onChange={(e) => { setText(e.target.value); const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= max) onChange(v); }} onBlur={() => setText(null)} />
  );
}

interface PackageFacts { count: number; size: number; missing: number }
/** How much sound a package of this song would hold. */
function usePackageFacts(p: Project, wanted: boolean): PackageFacts | null {
  const [facts, setFacts] = useState<PackageFacts | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void (async () => {
      const ids = [...assetsOf(p)], gone = new Set(await missingAssets(ids)), here = ids.filter((id) => !gone.has(id));
      const infos = await Promise.all(here.map((id) => getAsset(id)));
      if (live) setFacts({ count: here.length, missing: gone.size, size: infos.reduce((n, a) => n + (a?.size ?? 0), songJson(p).length) });
    })().catch(() => { /* the export says what is wrong */ });
    return () => { live = false; };
  }, [p, wanted]);
  return facts;
}
