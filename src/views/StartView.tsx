import { useMemo, type ReactNode } from 'react';
import { LEVELS } from '../app/levels';
import { setUi, showEditor, useLevel, useStudio } from '../app/studio';
import { Seg } from '../components/ui';
import { TrackIcon } from '../features/band/icons';
import { useActions } from '../features/projects/actions';
import { songsIn, when } from '../features/projects/facts';
import { readOpened } from '../features/projects/prefs';
import { loadLibrary } from '../state/library';
import { addBand, addTrack, emptyProject, startBand, withPlayers, type Project } from '../state/project';
import { newAudioTrack } from '../state/clips';
import './start.css';

const RECENT = 6;
interface Way { id: string; label: string; about: string; icon: ReactNode; run: () => void }

/** The first screen: ways to begin, and the songs that are already there. */
export function StartView() {
  const { api, openDialog } = useStudio(), act = useActions(), level = useLevel();
  const songs = loadLibrary(), recent = useMemo(() => songsIn([...songs], { kind: 'recent' }, readOpened()).slice(0, RECENT), [songs]);
  const begin = (p: Project, then?: () => void) => { void act.start(withPlayers(p)).then(then); };
  /** What was chosen here was made by choosing, so it is kept, and is there again after a reload. */
  const made = (p: Project): Project => ({ ...p, updatedAt: Math.max(Date.now(), p.createdAt + 1) });
  const ways: Way[] = [
    { id: 'record', label: 'Record something', about: 'Your voice or an instrument, through the microphone', icon: <TrackIcon id="voice" size={26} />, run: () => {
      const track = newAudioTrack('Audio');
      const p = addTrack(emptyProject(), track);
      // Whoever records alone gets a bar to come in on.
      begin(made({ ...p, playback: { ...p.playback, countIn: true } }), () => { setUi({ trackId: track.id }); showEditor('audio'); });
    } },
    { id: 'beat', label: 'Make a beat', about: 'A drum pattern to change step by step', icon: <TrackIcon id="drums" size={26} />, run: () => {
      const p = addBand(emptyProject(), 'drums');
      begin(made({ ...p, playback: { ...p.playback, loop: true } }), () => { setUi({ trackId: 'drums' }); showEditor('drums'); });
    } },
    { id: 'chords', label: 'Chords played for me', about: 'A progression with chords, bass and drums', icon: <TrackIcon id="chords" size={26} />, run: () => begin(made(startBand(emptyProject())), () => { setUi({ trackId: 'chords' }); showEditor('chords'); }) },
    { id: 'empty', label: 'Empty project', about: 'Eight bars and nothing in them', icon: <TrackIcon id="folder" size={26} />, run: () => begin(emptyProject(), () => setUi({ pane: 'arrange', fresh: 'empty' })) },
    { id: 'import', label: 'Import', about: 'A song, MIDI, MusicXML or a backup', icon: <TrackIcon id="wave" size={26} />, run: () => openDialog('import') },
  ];
  return (
    <div className="view start">
      <h1>What do you want to begin with?</h1>
      <ul className="start-ways">
        {ways.map((w) => <li key={w.id}><button type="button" className="start-way" onClick={w.run}>{w.icon}<span><b>{w.label}</b><small>{w.about}</small></span></button></li>)}
      </ul>
      {recent.length > 0 && (
        <section aria-labelledby="start-recent">
          <h2 id="start-recent">Recent songs</h2>
          <ul className="start-recent">
            {recent.map((p) => <li key={p.id}><button type="button" aria-current={p.id === api.current().id || undefined} onClick={() => act.open(p)}><span>{p.name}</span><small>{when(p.updatedAt)}</small></button></li>)}
          </ul>
        </section>
      )}
      <p className="start-more">
        {songs.length > 0 && <button type="button" className="btn" onClick={() => setUi({ mode: 'projects' })}>All songs</button>}
        <button type="button" className="btn" onClick={() => openDialog('new')}>More templates</button>
      </p>
      <section className="start-level" aria-labelledby="start-level">
        <h2 id="start-level">How much do you want to see?</h2>
        <Seg label="How much is shown" value={level} options={LEVELS.map((l) => ({ value: l.id, label: l.label }))} onChange={(to) => setUi({ level: to })} />
        <p>{LEVELS.find((l) => l.id === level)!.about}. You can change this at any time, and it never changes a song.</p>
      </section>
      <p className="start-kept">Your songs and recordings are kept in this browser, on this device, and nowhere else. Export a song as a package to keep a copy.</p>
    </div>
  );
}
