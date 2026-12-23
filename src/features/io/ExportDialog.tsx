import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStudio } from '../../app/studio';
import { renderArrangement, type Arrangement } from '../../audio/arrange';
import { mixLevels } from '../../audio/mix';
import { Seg, Switch } from '../../components/ui';
import { encodeShare } from '../../state/project';
import { chordChart } from './chordChart';
import { chooseDestination, FILE_KINDS, saveFile, shareFile, sharesFiles, type SaveOutcome } from './saveFile';
import { allSongs, backupJson, slug, songJson } from './songFiles';
import './io.css';

type Format = 'wav' | 'midi' | 'musicxml' | 'chart' | 'link' | 'song' | 'backup';
const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: 'wav', label: 'Audio', hint: 'WAV' },
  { id: 'midi', label: 'MIDI', hint: '.mid' },
  { id: 'musicxml', label: 'Score', hint: 'MusicXML' },
  { id: 'chart', label: 'Chord chart', hint: 'Text' },
  { id: 'link', label: 'Share link', hint: 'URL' },
  { id: 'song', label: 'Song file', hint: '.json' },
  { id: 'backup', label: 'All songs', hint: 'Backup' },
];

/** Longer links are cut off by some chat and mail apps. */
const LONG_LINK = 8000;

const mb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="io-fact"><dt>{label}</dt><dd>{children}</dd></div>;

export function ExportDialog({ arrangement, onClose }: { arrangement: Arrangement; onClose: () => void }) {
  const { project: p, flats, spell, toast } = useStudio();
  const [format, setFormat] = useState<Format>('wav');
  const [rate, setRate] = useState<44100 | 48000>(48000);
  const [bits, setBits] = useState<16 | 24>(24);
  const [band, setBand] = useState(true);
  /** 0..1 while audio is being rendered. */
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  /** A finished recording waiting for a tap: phones only open the share sheet straight from one. */
  const [ready, setReady] = useState<{ blob: Blob; name: string } | null>(null);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  useEffect(() => { setError(''); setReady(null); }, [format, rate, bits, p]);

  const name = slug(p.name);
  const seconds = (arrangement.total / 480) * (60 / p.bpm);
  const songs = useMemo(() => (format === 'backup' ? allSongs(p) : []), [format, p]);
  const link = useMemo(() => (format === 'link' ? `${location.origin}${location.pathname}#s=${encodeShare(p)}` : ''), [format, p]);
  const chart = useMemo(() => (format === 'chart' ? chordChart(p, flats, spell) : ''), [format, p, flats, spell]);
  const muted = [...p.tracks.filter((t) => t.mute).map((t) => t.name), ...(['chords', 'bass', 'drums'] as const).filter((c) => p.playback.mute[c])].length > 0;
  const soloed = p.tracks.some((t) => t.solo) || Object.values(p.playback.solo).some(Boolean);

  const finish = (outcome: SaveOutcome, what: string) => {
    if (outcome === 'cancelled') return;
    toast(outcome === 'saved' ? `${what} saved` : outcome === 'shared' ? `${what} shared` : `${what} downloaded`);
    onClose();
  };

  const exportAudio = async () => {
    const file = `${name}.wav`;
    const viaShare = sharesFiles(file, FILE_KINDS.wav);
    // The save dialog has to come before the work: browsers refuse to open it later on.
    const to = viaShare ? null : await chooseDestination(file, FILE_KINDS.wav);
    if (!viaShare && !to) return;
    const control = new AbortController();
    job.current = control;
    setProgress(0);
    try {
      const { renderWav } = await import('../../audio/renderAudio');
      const { blob } = await renderWav(arrangement, {
        bpm: p.bpm, humanize: p.playback.humanize, mix: mixLevels(p), sampleRate: rate, bits,
        signal: control.signal, onProgress: setProgress,
      });
      if (to) finish(await to.write(blob), 'Audio');
      else setReady({ blob, name: file });
    } catch (e) {
      await to?.discard();
      throw e;
    } finally { setProgress(null); }
  };

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); } catch { throw new Error('This browser does not allow copying here. Select the text and copy it yourself.'); }
    toast(`${what} copied`);
  };

  const run = async () => {
    setError('');
    try {
      switch (format) {
        case 'wav': await exportAudio(); break;
        case 'midi': {
          const { buildMidi } = await import('../../audio/midi');
          finish(await saveFile(buildMidi(renderArrangement(p), p, { band }), `${name}.mid`, FILE_KINDS.midi), 'MIDI file');
          break;
        }
        case 'musicxml': {
          const { toMusicXml } = await import('./musicxmlBridge');
          finish(await saveFile(await toMusicXml(p), `${name}.musicxml`, FILE_KINDS.musicxml), 'Score');
          break;
        }
        case 'chart': finish(await saveFile(chart, `${name}-chords.txt`, FILE_KINDS.chart), 'Chord chart'); break;
        case 'link': await copy(link, 'Link'); onClose(); break;
        case 'song': finish(await saveFile(songJson(p), `${name}.json`, FILE_KINDS.json), 'Song file'); break;
        case 'backup': finish(await saveFile(backupJson(songs), `stagewrite-backup-${new Date().toISOString().slice(0, 10)}.json`, FILE_KINDS.json), 'Backup'); break;
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setError((e as Error)?.message || 'The export failed. Try again.');
    }
  };

  const nothing = arrangement.notes.length === 0;
  const silentMidi = !band && !p.sections.some((s) => Object.values(s.notes).some((n) => n.length));
  const blocked = format === 'wav' && nothing ? 'This song has no notes or chords yet.'
    : format === 'midi' && (nothing || silentMidi) ? (nothing ? 'This song has no notes or chords yet.' : 'The tracks hold no notes yet. Include the band, or write something first.')
      : format === 'chart' && !p.sections.some((s) => s.chords.length) ? 'This song has no chords yet.'
        : format === 'backup' && !songs.length ? 'There are no saved songs yet.' : '';
  const busy = progress !== null;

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

      <div className="io-options">
        {format === 'wav' && (
          <>
            <p>The whole song as you hear it, with the mixer's levels and pan. The metronome is left out.</p>
            <div className="io-row"><span>Sample rate</span><Seg label="Sample rate" value={rate} onChange={setRate} options={[{ value: 44100, label: '44.1 kHz' }, { value: 48000, label: '48 kHz' }]} /></div>
            <div className="io-row"><span>Bit depth</span><Seg label="Bit depth" value={bits} onChange={setBits} options={[{ value: 16, label: '16-bit' }, { value: 24, label: '24-bit' }]} /></div>
            <dl>
              <Fact label="Length">{clock(seconds)}, then 2 seconds to ring out</Fact>
              <Fact label="Size">{mb((seconds + 2) * rate * 2 * (bits / 8))}</Fact>
              {(muted || soloed) && <Fact label="Mixer">{soloed ? 'Only soloed parts are included' : 'Muted parts are left out'}</Fact>}
            </dl>
          </>
        )}
        {format === 'midi' && (
          <>
            <p>Notes, instruments, tempo, metre and section names, for any music software. Muted parts are included.</p>
            <Switch checked={band} onChange={setBand} label="Include the band" desc="Chords, bass and drums as separate tracks" />
          </>
        )}
        {format === 'musicxml' && <p>Written tracks and chord symbols as notation, for MuseScore, Dorico, Sibelius and Finale. The band's own parts are not notated.</p>}
        {format === 'chart' && (blocked ? <p>Chords by bar and section, as plain text.</p> : <><pre className="io-chart" tabIndex={0} aria-label="Preview">{chart}</pre>
          <button type="button" className="btn io-copy" onClick={() => { void copy(chart, 'Chord chart').catch((e: Error) => setError(e.message)); }}>Copy text</button></>)}
        {format === 'link' && (
          <>
            <p>Anybody with the link can open their own copy. The song is inside the link itself; nothing is uploaded. Band levels, drum edits and lyrics past 2,000 characters are not included.</p>
            <input className="input mono" readOnly value={link} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
            {link.length > LONG_LINK && <p className="io-note">This link is {link.length.toLocaleString('en-GB')} characters long. Many mail and chat apps cut links like this short. Send a song file instead. <button type="button" className="io-inline" onClick={() => setFormat('song')}>Use a song file</button></p>}
          </>
        )}
        {format === 'song' && <p>Everything in this song, for another device or another person. Open it with Import.</p>}
        {format === 'backup' && <><p>Every song on this device in one file. Version history is not included.</p><dl><Fact label="Songs">{songs.length}</Fact></dl></>}
        {blocked && <p className="io-note">{blocked}</p>}
        {error && <p role="alert" className="field-error">{error}</p>}
      </div>

      <footer className="dialog-foot">
        {busy ? (
          <>
            <progress className="io-progress" max={1} value={progress} aria-label="Rendering audio" />
            <span className="mono io-percent">{Math.round(progress * 100)}%</span>
            <button type="button" className="btn" onClick={() => job.current?.abort()}>Cancel</button>
          </>
        ) : ready ? (
          <>
            <span className="io-ready" role="status">Your audio is ready, {mb(ready.blob.size)}.</span>
            <button type="button" className="btn primary" onClick={() => { void shareFile(ready.blob, ready.name, FILE_KINDS.wav).then((r) => finish(r, 'Audio')); }}>Save or share</button>
          </>
        ) : <button type="button" className="btn primary" disabled={!!blocked} onClick={() => { void run(); }}>{format === 'link' ? 'Copy link' : 'Export'}</button>}
      </footer>
    </div>
  );
}
