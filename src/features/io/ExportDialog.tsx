import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStudio, useUi } from '../../app/studio';
import { renderArrangement, type Arrangement } from '../../audio/arrange';
import { busesThatReact, stemsOf, type StemKind } from '../../audio/stems';
import { wavBytes, type BitDepth } from '../../audio/wav';
import { Seg, Switch } from '../../components/ui';
import { barsUntil, tickOfBar } from '../../music/metre';
import { getAsset, missingAssets } from '../../state/assets';
import { assetsOf } from '../../state/daw';
import { encodeShare, type Project } from '../../state/project';
import { clampLoop } from '../arrange/layout';
import { backupName, fullBackup } from '../projects/backup';
import { ARCHIVE_MAX, tooLargeMessage } from './archive';
import { chordChart } from './chordChart';
import { dB, dbText, FIT_PEAK, lengthOf, mixFile, NORMAL_PEAK, renderMix, renderStems, stemBytes, type AudioSettings, type Mix } from './exportAudio';
import { sizeLabel } from './importAudioFiles';
import { packLibrary, packSong } from './package';
import { chooseDestination, FILE_KINDS, saveFile, saveWork, shareFile, sharesFiles, type Destination, type FileKind, type SaveOutcome } from './saveFile';
import { allSongs, backupJson, slug, songJson } from './songFiles';
import './io.css';

type Format = 'wav' | 'stems' | 'midi' | 'musicxml' | 'chart' | 'link' | 'package' | 'song' | 'backup';
const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: 'wav', label: 'Audio', hint: 'WAV' },
  { id: 'stems', label: 'Stems', hint: 'WAVs in a ZIP' },
  { id: 'midi', label: 'MIDI', hint: '.mid' },
  { id: 'musicxml', label: 'Score', hint: 'MusicXML' },
  { id: 'chart', label: 'Chord chart', hint: 'Text' },
  { id: 'link', label: 'Share link', hint: 'URL' },
  { id: 'package', label: 'Package', hint: '.stagewrite' },
  { id: 'song', label: 'Song file', hint: '.json' },
  { id: 'backup', label: 'All songs', hint: 'Backup' },
];

/** Longer links are cut off by some chat and mail apps. */
const LONG_LINK = 8000;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="io-fact"><dt>{label}</dt><dd>{children}</dd></div>;

type Part = 'song' | 'loop' | 'bars';
/** A finished render that goes above full scale and is waiting for a decision. */
type Loud = { peak: number; what: string } & ({ kind: 'mix'; mix: Mix } | { kind: 'stems'; blob: Blob });

export function ExportDialog({ arrangement, onClose }: { arrangement: Arrangement; onClose: () => void }) {
  const { project: p, flats, spell, toast } = useStudio();
  const [format, setFormat] = useState<Format>('wav');
  const [rate, setRate] = useState<44100 | 48000>(48000);
  const [bits, setBits] = useState<BitDepth>(24);
  const [part, setPart] = useState<Part>('song');
  const { metres } = arrangement, barCount = Math.max(1, barsUntil(metres, arrangement.total));
  const [bars, setBars] = useState<[number, number]>([1, barCount]);
  const [ring, setRing] = useState(true);
  const [normal, setNormal] = useState(false);
  const [stemKind, setStemKind] = useState<StemKind>('tracks');
  const [stemFx, setStemFx] = useState(true);
  const [band, setBand] = useState(true);
  /** 0..1 while something is being made. */
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  /** A finished recording waiting for a tap: phones only open the share sheet straight from one. */
  const [ready, setReady] = useState<{ blob: Blob; name: string; kind: FileKind; what: string } | null>(null);
  const [loud, setLoud] = useState<Loud | null>(null);
  /** Where the file goes, kept while a decision is awaited. */
  const to = useRef<Destination | null>(null);
  const job = useRef<AbortController | null>(null);
  const warning = useRef<HTMLDivElement>(null);
  // On a phone it would be below the edge, under buttons that make no sense without it.
  useEffect(() => { if (loud) warning.current?.scrollIntoView({ block: 'center' }); }, [loud]);
  const letGo = () => { const d = to.current; to.current = null; return d?.discard(); };
  useEffect(() => () => { job.current?.abort(); void letGo(); }, []);
  useEffect(() => { setError(''); setReady(null); setLoud(null); void letGo(); }, [format, rate, bits, part, bars, ring, normal, stemKind, stemFx, p]);

  const region = clampLoop(useUi((s) => s.loopRegion), arrangement.total);
  const range = part === 'loop' && region ? region : part === 'bars' ? { start: tickOfBar(metres, bars[0] - 1), end: Math.min(arrangement.total, tickOfBar(metres, bars[1])) } : null;
  const settings: AudioSettings = { rate, bits, range, ring };
  const { music, tail } = lengthOf(p, arrangement, settings), seconds = music + tail;

  const name = slug(p.name);
  const files = useMemo(() => assetsOf(p).size, [p]);
  const songs = useMemo(() => (format === 'backup' ? allSongs(p) : []), [format, p]);
  const songsWithSound = useMemo(() => songs.filter((s) => assetsOf(s).size).length, [songs]);
  const [withSound, setWithSound] = useState(true);
  const stems = useMemo(() => (format === 'stems' ? stemsOf(p, arrangement, stemKind, stemFx) : []), [format, p, arrangement, stemKind, stemFx]);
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
  const deliver = async (blob: Blob, file: string, kind: FileKind, what: string, after = '') => {
    const d = to.current;
    to.current = null;
    if (d) finish(await d.write(blob), what, after); else setReady({ blob, name: file, kind, what });
  };
  /** Do something slow with progress and Cancel. */
  const work = async <T,>(fn: (w: { signal: AbortSignal; onProgress: (x: number) => void }) => Promise<T>): Promise<T> => {
    const control = new AbortController();
    job.current = control;
    setProgress(0);
    try { return await fn({ signal: control.signal, onProgress: setProgress }); } finally { setProgress(null); }
  };
  /** The save dialog has to come before the work: browsers refuse to open it later on. False when the user backs out. */
  const place = async (file: string, kind: FileKind) => {
    await letGo();
    if (sharesFiles(file, kind)) return true;
    to.current = await chooseDestination(file, kind);
    return to.current !== null;
  };
  const peakNote = (peak: number) => (peak > 1.0001 ? `. Its loudest point is ${dbText(peak)} above full scale` : peak > 0 ? `. Peak ${dB(peak) > -0.05 ? '0.0' : `−${dbText(peak).replace(' dB', '')}`} dB` : '. It is silent');

  const saveMix = (mix: Mix, depth: BitDepth, gain: number) => work(async (w) => {
    await deliver(await mixFile(mix, { rate, bits: depth }, gain, w), `${name}.wav`, FILE_KINDS.wav, 'Audio', peakNote(mix.peak * gain));
  });
  const exportMix = async () => {
    if (!await place(`${name}.wav`, FILE_KINDS.wav)) return;
    const mix = await work((w) => renderMix(p, arrangement, settings, w));
    if (normal) return saveMix(mix, bits, mix.peak ? NORMAL_PEAK / mix.peak : 1);
    if (mix.peak > 1 && bits !== 32) { setLoud({ kind: 'mix', mix, peak: mix.peak, what: 'The mix' }); return; }
    await saveMix(mix, bits, 1);
  };
  const exportStems = async (depth = bits, gain = 1, again = false) => {
    const file = `${name}-stems.zip`;
    if (!again && !await place(file, FILE_KINDS.zip)) return;
    const r = await work((w) => renderStems(p, arrangement, { ...settings, bits: depth, kind: stemKind, effects: stemFx, gain }, w));
    if (r.loud.length && depth !== 32) setLoud({ kind: 'stems', blob: r.blob, peak: r.peak, what: r.loud.length === 1 ? `The stem "${r.loud[0]}"` : `${r.loud.length} stems` });
    else await deliver(r.blob, file, FILE_KINDS.zip, many(r.count, 'stem'));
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
      if (x.kind === 'mix') await saveMix(x.mix, how === 'float' ? 32 : bits, how === 'down' ? FIT_PEAK / x.peak : 1);
      else if (how === 'clip') await deliver(x.blob, `${name}-stems.zip`, FILE_KINDS.zip, 'Stems');
      else await exportStems(how === 'float' ? 32 : bits, how === 'down' ? FIT_PEAK / x.peak : 1, true);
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
        return finish(await saveFile(buildMidi(renderArrangement(p), p, { band }), `${name}.mid`, FILE_KINDS.midi), 'MIDI file');
      }
      case 'musicxml': {
        const { toMusicXml } = await import('./musicxmlBridge');
        return finish(await saveFile(await toMusicXml(p), `${name}.musicxml`, FILE_KINDS.musicxml), 'Score');
      }
      case 'chart': return finish(await saveFile(chart, `${name}-chords.txt`, FILE_KINDS.chart), 'Chord chart');
      case 'link': await copy(link, 'Link'); return onClose();
      case 'package': return finish(await saveWork(`${name}.stagewrite`, FILE_KINDS.package, () => work((w) => packSong(p, w).then((r) => r.blob))), 'Package');
      case 'song': return finish(await saveFile(songJson(p), `${name}.json`, FILE_KINDS.json), 'Song file');
      case 'backup':
        if (songsWithSound && withSound) {
          let missing = 0;
          const outcome = await saveWork(backupName().replace('.json', '.stagewrite'), FILE_KINDS.package, () => work(async (w) => { const r = await packLibrary((await fullBackup(p)).json, w); missing = r.missing.length; return r.blob; }));
          return finish(outcome, 'Backup', missing ? `, without ${missing} sound file${missing === 1 ? '' : 's'} that ${missing === 1 ? 'is' : 'are'} not on this device` : '');
        }
        return finish(await saveFile(backupJson(songs), backupName(), FILE_KINDS.json), 'Backup');
    }
  };

  const sound = arrangement.notes.length > 0 || (arrangement.clips?.length ?? 0) > 0;
  const nothing = arrangement.notes.length === 0;
  const silentMidi = !band && !p.sections.some((s) => Object.values(s.notes).some((n) => n.length)) && !p.blocks.length;
  const audio = format === 'wav' || format === 'stems';
  const bytes = format === 'stems' ? stemBytes(stems.length, seconds, settings) : wavBytes(seconds, rate, bits);
  const blocked = audio && !sound ? 'This song has no notes, chords or recordings yet.'
    : audio && music <= 0 ? 'Choose at least one bar.'
      : format === 'stems' && !stems.length ? 'Nothing would be heard: every part is muted.'
        : format === 'stems' && bytes > ARCHIVE_MAX ? `${tooLargeMessage(bytes)} Export a shorter part, or fewer bits.`
          : format === 'midi' && (nothing || silentMidi) ? (nothing ? (files ? 'This song has recordings only, and MIDI cannot carry those. Export audio instead.' : 'This song has no notes or chords yet.') : 'The tracks hold no notes yet. Include the band, or write something first.')
            : format === 'chart' && !p.sections.some((s) => s.chords.length) ? 'This song has no chords yet.'
              : format === 'package' && pack && pack.size > ARCHIVE_MAX ? tooLargeMessage(pack.size)
                : format === 'backup' && !songs.length ? 'There are no saved songs yet.' : '';
  const busy = progress !== null;
  const recordings = files > 0 ? `This song uses ${many(files, 'sound file')}, which` : '';

  return (
    <div className="io-export">
      <div className="io-formats" role="radiogroup" aria-label="Format">
        {FORMATS.map((f) => (
          <label key={f.id}>
            <input type="radio" name="export-format" value={f.id} checked={format === f.id} disabled={busy} onChange={() => setFormat(f.id)} />
            <span>{f.label}</span><small>{f.hint}</small>
          </label>
        ))}
      </div>

      <fieldset className="io-options" disabled={busy || !!loud} aria-label="Options">
        {audio && (
          <>
            <p>{format === 'wav' ? 'The song as you hear it, with the mixer\'s levels, pan and effects. The metronome is left out.' : 'One file for each part, for mixing somewhere else. All of them start together and are equally long, so they line up.'}</p>
            {format === 'stems' && (
              <>
                <div className="io-row"><span>Files</span><Seg label="Files" value={stemKind} onChange={setStemKind} options={[{ value: 'tracks', label: 'Every track' }, { value: 'buses', label: 'Every bus' }]} /></div>
                {stemKind === 'tracks' && <Switch checked={stemFx} onChange={setStemFx} label="With effects" desc={stemFx ? 'Effects, sends and buses are in each file' : 'Only level, pan and automation of them'} />}
              </>
            )}
            <div className="io-row"><span>Part</span><Seg label="Part" value={part === 'loop' && !region ? 'song' : part} onChange={setPart} options={[{ value: 'song', label: 'Whole song' }, ...(region ? [{ value: 'loop' as const, label: 'Loop region' }] : []), { value: 'bars', label: 'Bars' }]} /></div>
            {part === 'bars' && (
              <div className="io-row"><span>Bars</span>
                <span className="io-bars"><BarField label="From bar" value={bars[0]} max={barCount} onChange={(v) => setBars(([, b]) => [v, Math.max(v, b)])} /> to <BarField label="To bar" value={bars[1]} max={barCount} onChange={(v) => setBars(([a]) => [Math.min(a, v), v])} /></span>
              </div>
            )}
            <div className="io-row"><span>End</span><Seg label="End" value={ring ? 'ring' : 'cut'} onChange={(v) => setRing(v === 'ring')} options={[{ value: 'ring', label: 'Ring out' }, { value: 'cut', label: 'On the bar line' }]} /></div>
            <div className="io-row"><span>Sample rate</span><Seg label="Sample rate" value={rate} onChange={setRate} options={[{ value: 44100, label: '44.1 kHz' }, { value: 48000, label: '48 kHz' }]} /></div>
            <div className="io-row"><span>Bit depth</span><Seg label="Bit depth" value={bits} onChange={setBits} options={[{ value: 16, label: '16-bit' }, { value: 24, label: '24-bit' }, { value: 32, label: '32-bit float' }]} /></div>
            {format === 'wav' && <Switch checked={normal} onChange={setNormal} label="Normalise" desc="Set the loudest point to −1 dB, up or down" />}
            <dl>
              <Fact label="Length">{clock(music)}{tail ? `, then ${Math.round(tail) === 1 ? '1 second' : `${Math.round(tail)} seconds`} to ring out` : ', ending on the bar line'}</Fact>
              <Fact label="Size">{format === 'stems' ? `${many(stems.length, 'file')}, ${sizeLabel(bytes)} together` : sizeLabel(bytes)}</Fact>
              {bits === 16 && <Fact label="Dither">Triangular, so quiet endings stay smooth</Fact>}
              {(muted || soloed) && <Fact label="Mixer">{soloed ? 'Only soloed parts are included' : 'Muted parts are left out'}</Fact>}
              {format === 'stems' && <Fact label="Master">Its level is in the stems. {p.master.style === 'classic' ? 'The glue and limiter of the classic master are' : 'Effects on the master are'} not, because they answer to the whole mix.</Fact>}
              {format === 'stems' && <Fact label="Sum">{stemKind === 'tracks' && !stemFx ? 'Without effects, the files do not add up to the mix.'
                : stemKind === 'tracks' && reacting.length ? `Close to the mix, but not the same: ${reacting.join(', ')} ${reacting.length === 1 ? 'has' : 'have'} effects that react to all parts at once. Stems of every bus do add up.`
                  : `Added together they are the mix before the master's effects.${stems.some((s) => s.inside) ? ' Buses inside other buses are in a folder of their own; leave those out.' : ''}`}</Fact>}
            </dl>
          </>
        )}
        {format === 'midi' && (
          <>
            <p>Notes, instruments, tempo, metre and section names, for any music software. Muted parts are included.</p>
            <Switch checked={band} onChange={setBand} label="Include the band" desc="Chords, bass and drums as separate tracks" />
            {files > 0 && !blocked && <p className="io-note">{recordings} MIDI cannot carry. They are left out, and so are effects.</p>}
          </>
        )}
        {format === 'musicxml' && <><p>Written tracks and chord symbols as notation, for MuseScore, Dorico, Sibelius and Finale. The band's own parts are not notated.</p>{files > 0 && <p className="io-note">{recordings} a score cannot carry. They are left out.</p>}</>}
        {format === 'chart' && (blocked ? <p>Chords by bar and section, as plain text.</p> : <><pre className="io-chart" tabIndex={0} aria-label="Preview">{chart}</pre>
          <button type="button" className="btn io-copy" onClick={() => { void copy(chart, 'Chord chart').catch((e: Error) => setError(e.message)); }}>Copy text</button></>)}
        {format === 'link' && (
          <>
            <p>Anybody with the link can open their own copy. The song is inside the link itself; nothing is uploaded. Band levels, drum edits and lyrics past 2,000 characters are not included.</p>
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
        {format === 'backup' && (
          <>
            <p>Every song on this device in one file. Version history is not included.</p>
            {songsWithSound > 0 && <Switch checked={withSound} onChange={setWithSound} label="With sound files" desc="Every recording and import on this device, too" />}
            <dl><Fact label="Songs">{songs.length}</Fact></dl>
            {songsWithSound > 0 && !withSound && <p className="io-note">{songsWithSound === 1 ? 'One song uses' : `${songsWithSound} songs use`} sound files, and this backup does not contain them.</p>}
          </>
        )}
        {blocked && <p className="io-note">{blocked}</p>}
        {loud && (
          <div className="io-note" role="alert" ref={warning}>
            <p>{loud.what} {loud.kind === 'stems' && !loud.what.startsWith('The') ? 'go' : 'goes'} {dbText(loud.peak)} above full scale{loud.kind === 'mix' ? `, at ${loud.mix.over.toLocaleString('en-GB')} samples` : ''}. A {bits}-bit file cannot hold that: the peaks would be cut off, which can be heard as distortion.</p>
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
            <button type="button" className="btn" onClick={() => decide('float')}>Use 32-bit float</button>
            <button type="button" className="btn primary" onClick={() => decide('down')}>Turn down {(dB(loud.peak / FIT_PEAK)).toFixed(1)} dB</button>
          </>
        ) : ready ? (
          <>
            <span className="io-ready" role="status">Your audio is ready, {sizeLabel(ready.blob.size)}.</span>
            <button type="button" className="btn primary" onClick={() => { void shareFile(ready.blob, ready.name, ready.kind).then((r) => finish(r, ready.what)); }}>Save or share</button>
          </>
        ) : <button type="button" className="btn primary" disabled={!!blocked} onClick={() => { void attempt(run); }}>{format === 'link' ? 'Copy link' : 'Export'}</button>}
      </footer>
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
