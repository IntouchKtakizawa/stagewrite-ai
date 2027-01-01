import { useCallback, useEffect, useMemo, useState } from 'react';
import { setUi, showEditor, useStudio } from '../../app/studio';
import { IconPlay, IconStop } from '../../components/Icons';
import { INSTRUMENT_INFO } from '../../audio/presets';
import { LIMITS, withPlayers, type Project } from '../../state/project';
import { listUserTemplates, putUserTemplates, removeUserTemplate, saveAsTemplate, songFrom, TEMPLATES, type UserTemplate } from '../../state/templates';
import { useActions } from './actions';
import { clock, factsOf, isSilent } from './facts';
import { ConfirmDialog, NameDialog, type NameRequest, type Question } from './NameDialog';
import { Overview, Structure } from './Overview';
import { usePreview } from './preview';
import './projects.css';

interface Choice { id: string; name: string; about: string; audio?: boolean; song: Project; own?: UserTemplate }
const BUILT_IN: Choice[] = TEMPLATES.map((t) => ({ id: t.id, name: t.name, about: t.about, audio: t.kind === 'audio', song: withPlayers(t.build()) }));

export function TemplateDialog({ onClose }: { onClose: () => void }) {
  const { project, api } = useStudio();
  const act = useActions();
  const preview = usePreview();
  const [mine, setMine] = useState<UserTemplate[]>([]);
  const [picked, setPicked] = useState('blank');
  /** Shown here, because a message under the dialog would not be seen. */
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<NameRequest | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);

  const load = useCallback(() => listUserTemplates().then(setMine, () => setError('Your own templates could not be read just now.')), []);
  useEffect(() => { void load(); }, [load]);

  const own = useMemo(() => mine.map((t): Choice => ({ id: t.id, name: t.name, about: 'Saved from one of your songs.', song: t.project, own: t })), [mine]);
  const all = [...BUILT_IN, ...own];
  const choice = all.find((c) => c.id === picked) ?? BUILT_IN[0];
  const facts = factsOf(choice.song);
  const silent = isSilent(choice.song);
  const playing = preview.id === choice.id;
  const taken = (name: string, except?: string) => (mine.some((t) => t.id !== except && t.name.toLowerCase() === name.toLowerCase()) ? 'You already have a template with this name.' : null);

  const pick = (id: string) => { preview.stop(); setError(null); setPicked(id); };
  const create = () => {
    const bare = choice.id === 'blank' || choice.id === 'empty';
    preview.stop();
    const song = songFrom(choice.song, bare ? 'Untitled song' : choice.name);
    if (bare) setUi({ fresh: choice.id === 'empty' ? 'empty' : 'chords' });
    void act.start(bare ? { ...song, updatedAt: song.createdAt } : song).then(() => { if (choice.audio) showEditor('audio'); });
    onClose();
  };
  const saveCurrent = () => setAsking({
    title: 'Save as a template', label: 'Template name', value: project.name, max: LIMITS.name, action: 'Save template', check: (n) => taken(n), run: (name) => {
      void saveAsTemplate(api.current(), name).then(async (t) => {
        if (!t) { setError('The template could not be saved. This browser\'s storage is full or blocked.'); return; }
        await load();
        setPicked(t.id);
      });
    },
  });
  const rename = (t: UserTemplate) => setAsking({
    title: 'Rename template', label: 'Template name', value: t.name, max: LIMITS.name, action: 'Rename', check: (n) => taken(n, t.id), run: (name) => {
      void putUserTemplates([{ ...t, name, project: { ...t.project, name } }]).then((ok) => { if (!ok) setError('The new name could not be saved.'); return load(); });
    },
  });
  const remove = (t: UserTemplate) => setQuestion({
    title: 'Delete template', text: `"${t.name}" will be deleted. Songs made from it stay as they are.`, action: 'Delete template', danger: true, run: () => {
      preview.stop();
      void removeUserTemplate(t.id).then((ok) => { if (!ok) setError('The template could not be deleted.'); else setPicked('blank'); return load(); });
    },
  });

  const option = (c: Choice) => (
    <label key={c.id} className={`pj-template ${c.id === choice.id ? 'on' : ''}`} onDoubleClick={create}>
      <input type="radio" className="sr-only" name="template" checked={c.id === choice.id} onChange={() => pick(c.id)} />
      <span className="pj-template-name">{c.name}</span>
      <span className="mono pj-note">{factsOf(c.song).metre}</span>
    </label>
  );

  return (
    <>
      <div className="pj-templates">
        <div className="pj-template-list" role="radiogroup" aria-label="Template">
          <h3>Writing</h3>
          {BUILT_IN.filter((c) => !c.audio).map(option)}
          <h3>Recording and producing</h3>
          {BUILT_IN.filter((c) => c.audio).map(option)}
          {own.length > 0 && <><h3>Your templates</h3>{own.map(option)}</>}
        </div>
        <section className="pj-template-view" aria-label={`Preview of ${choice.name}`}>
          <h3>{choice.name}</h3>
          <p>{choice.about}</p>
          <p className="pj-facts"><span>{facts.key}</span><span><b className="mono">{choice.song.bpm}</b> BPM</span><span className="mono">{facts.metre}</span><span><b className="mono">{facts.bars}</b> bars</span><span className="mono">{clock(facts.seconds)}</span></p>
          <Overview song={choice.song} />
          <Structure key={choice.id} song={choice.song} onPlayFrom={(tick) => preview.play(choice.id, choice.song, tick)} />
          <p className="pj-note">Tracks: {choice.song.tracks.map((t) => `${t.name} (${t.kind === 'audio' ? 'audio' : (t.patch?.name ?? INSTRUMENT_INFO[t.instrument].label).toLowerCase()})`).join(', ') || 'none'}</p>
          {choice.own && <div className="pj-own"><button type="button" className="btn" onClick={() => rename(choice.own!)}>Rename</button><button type="button" className="btn danger" onClick={() => remove(choice.own!)}>Delete</button></div>}
        </section>
      </div>
      {error && <p className="pj-history-note field-error" role="alert">{error}</p>}
      <footer className="dialog-foot pj-template-foot">
        <button type="button" className="btn ghost" onClick={saveCurrent}>Save this song as a template</button>
        <span className="pj-grow" />
        <button type="button" className="btn" disabled={silent} title={silent ? 'There is nothing to play in this one' : undefined} onClick={() => (playing ? preview.stop() : preview.play(choice.id, choice.song))}>
          {playing ? <IconStop size={15} /> : <IconPlay size={15} />}{playing ? (preview.loading ? 'Loading' : 'Stop') : 'Listen'}
        </button>
        <button type="button" className="btn primary" onClick={create}>Create song</button>
      </footer>
      <NameDialog request={asking} onClose={() => setAsking(null)} />
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
    </>
  );
}
