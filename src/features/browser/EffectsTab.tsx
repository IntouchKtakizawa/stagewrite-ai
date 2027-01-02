import { useEffect, useState, type DragEvent } from 'react';
import { raiseLevel, useShows, useStudio } from '../../app/studio';
import { IconSearch, IconStar, IconTrash } from '../../components/Icons';
import { uid } from '../../music/theory';
import { chainMacros } from '../../audio/fx/chains';
import { macroRecipes } from '../../state/macros';
import { addInserts, channelName, insertsFull, stripOf } from '../../state/mixer';
import { useSelectedChannel } from '../band/useChannelActions';
import { chainsFor, kindOf, VOCAL_PRESETS } from '../mixer/chains';
import { useLoadChannelPreset } from '../mixer/VocalPresets';
import { effectsAt, findEffects, toggleFavourite, useFavourites } from '../mixer/catalog';
import { SaveAs } from '../mixer/EffectPanel';
import { DRAG_RECIPES, effectName, freshEffect, openInsert, type Recipe } from '../mixer/inserts';
import { dropChannelPreset, saveChannelPreset, usePresets } from '../mixer/presets';
import { onWanted, wantedEffects } from './wanted';
import '../mixer/mixer.css';
import './effects.css';

const carry = (list: readonly Recipe[]) => (e: DragEvent) => { e.dataTransfer.setData(DRAG_RECIPES, JSON.stringify(list)); e.dataTransfer.effectAllowed = 'copy'; };

/** Effects and whole channels of effects, for the selected channel or to be dragged onto any other. */
export function EffectsTab() {
  const { api, project: p, toast } = useStudio();
  const channel = useSelectedChannel() ?? 'master', name = channelName(p, channel);
  const [words, setWords] = useState(wantedEffects), advanced = useShows('advanced');
  useEffect(() => onWanted(setWords), []);
  const [naming, setNaming] = useState(false);
  const favourites = useFavourites(), mine = usePresets().channels, strip = stripOf(p, channel);
  const studio = useShows('studio'), full = insertsFull(p, channel);
  const kind = kindOf(p, channel), effects = (slips: boolean) => effectsAt(findEffects(words, favourites, undefined, slips), advanced);
  // A slip of the finger only counts when neither list has the words as they are.
  const slips = !effects(false).length && !chainsFor(words, kind, false).length, found = effects(slips), shelves = studio ? found : [];
  /** What the words also name, one level up. */
  const above = studio || !words.trim() ? [] : found.flatMap((s) => s.effects);
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (...text: string[]) => want.every((w) => text.join(' ').toLowerCase().includes(w));
  const chains = chainsFor(words, kind, slips), own = mine.filter((c) => fits(c.name, 'preset channel', ...c.inserts.map((i) => effectName(i.type))));

  const audio = p.tracks.some((t) => t.id === channel && t.kind === 'audio');
  const vocal = audio ? VOCAL_PRESETS.filter((c) => chains.some((x) => x.id === c.id)) : [];
  const otherChains = chains.filter((c) => !vocal.some((x) => x.id === c.id));
  const load = useLoadChannelPreset(channel);

  const add = (type: string) => {
    const inserts = freshEffect(api.current(), channel, type);
    api.update((q) => addInserts(q, channel, inserts));
    openInsert(channel, inserts[0].id);
    toast(`Added ${effectName(type)} to ${name}`);
  };
  const save = (title: string | null) => {
    setNaming(false);
    if (title && !saveChannelPreset({ id: uid() + uid(), name: title, inserts: strip.inserts.map(({ type, on, params, mix }) => ({ type, on, params, ...(mix !== undefined && { mix }) })), macros: macroRecipes(p, channel) })) toast('The browser would not keep the preset. It is there until the page closes.');
  };
  return (
    <div className="effects-tab">
      <div className="fx-tab-head">
        <label className="fx-search"><IconSearch size={14} /><input type="search" className="input" value={words} onChange={(e) => setWords(e.target.value)} placeholder={studio ? 'Search effects' : 'Search sounds'} aria-label="Search effects" autoComplete="off" spellCheck={false} /></label>
        <p>{full && studio ? <>{name} has no room for more effects.</> : studio ? <>A click adds to <strong>{name}</strong>. Drag to any other channel.</> : <>A click gives <strong>{name}</strong> a ready-made sound. Its knobs are in the inspector.</>}</p>
      </div>
      {vocal.length > 0 && (
        <section aria-label="Vocal presets">
          <h2>Vocal presets</h2>
          {vocal.map((c) => <div key={c.id} className="fx-row" draggable onDragStart={carry(c.inserts)}><button type="button" className="fx-item" title={`Takes the place of the effects on ${name}`} onClick={() => load(c.name, c.inserts, chainMacros(c))}><strong>{c.name}</strong><small>{c.about}</small></button></div>)}
        </section>
      )}
      {shelves.map((s) => (
        <section key={s.title} aria-label={s.title}>
          <h2>{s.title}</h2>
          {s.effects.map((e) => (
            <div key={e.id} className="fx-row" draggable onDragStart={carry([{ type: e.id }])}>
              <button type="button" className="fx-item" disabled={full} aria-label={`Add ${e.name} to ${name}`} onClick={() => add(e.id)}><strong>{e.name}</strong><small>{e.about}</small></button>
              <button type="button" className="icon-btn" aria-pressed={favourites.has(e.id)} aria-label={`${e.name} is a favourite`} title={favourites.has(e.id) ? 'Take out of the favourites' : 'Add to the favourites'} onClick={() => toggleFavourite(e.id)}><IconStar size={14} filled={favourites.has(e.id)} /></button>
            </div>
          ))}
        </section>
      ))}
      {above.length > 0 && <p className="fx-none"><button type="button" className="btn" onClick={() => raiseLevel('studio', above[0].name)}>{above.length === 1 ? `${above[0].name} is in Studio. Show it` : `${above[0].name} and ${above.length - 1} more ${above.length === 2 ? 'effect' : 'effects'} are in Studio. Show them`}</button></p>}
      {otherChains.length > 0 && (
        <section aria-label="Channel chains">
          <h2>{studio ? 'Channel chains' : 'Ready-made sounds'}</h2>
          {otherChains.map((c) => <div key={c.id} className="fx-row" draggable onDragStart={carry(c.inserts)}><button type="button" className="fx-item" title={`Takes the place of the effects on ${name}`} onClick={() => load(c.name, c.inserts, chainMacros(c))}><strong>{c.name}</strong><small>{c.for}. {c.about}</small></button></div>)}
        </section>
      )}
      {(studio || own.length > 0) && <section aria-label="Your channel presets">
        <h2>Your channel presets</h2>
        {own.map((c) => (
          <div key={c.id} className="fx-row" draggable onDragStart={carry(c.inserts)}>
            <button type="button" className="fx-item" title={`Takes the place of the effects on ${name}`} onClick={() => load(c.name, c.inserts, c.macros)}><strong>{c.name}</strong><small>{c.inserts.map((i) => effectName(i.type)).join(', ')}</small></button>
            <button type="button" className="icon-btn" aria-label={`Delete the preset ${c.name}`} title="Delete" onClick={() => { dropChannelPreset(c.id); toast(`Deleted the preset ${c.name}`, { label: 'Undo', run: () => { saveChannelPreset(c); } }); }}><IconTrash size={14} /></button>
          </div>
        ))}
        {naming ? <SaveAs label="Name of the channel preset" onDone={save} />
          : studio && <button type="button" className="btn fx-save" disabled={!strip.inserts.length} title={strip.inserts.length ? undefined : `${name} has no effects yet`} onClick={() => setNaming(true)}>Save the effects of {name}</button>}
      </section>}
      {!shelves.length && !chains.length && !own.length && !above.length && <p className="fx-none">Nothing matches "{words}".</p>}
    </div>
  );
}
