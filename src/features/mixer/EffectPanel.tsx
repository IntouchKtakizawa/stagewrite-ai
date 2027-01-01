import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { engine } from '../../audio/engine';
import type { FxNode } from '../../audio/fx/host';
import { PLUGIN, pluginOf } from '../../audio/plugins/catalogue';
import { knowsNoise } from '../../audio/fx/kernels/denoise';
import { effectOf } from '../../audio/fx/registry';
import { fillParams, formatParam, fromUnit, toUnit, type EffectBase, type ParamDef } from '../../audio/fx/types';
import { useShows, useStudio, useUi } from '../../app/studio';
import { IconMore, IconTrash, IconX } from '../../components/Icons';
import { BLEND, SWITCH, type Insert } from '../../state/daw';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { Seg, Switch } from '../../components/ui';
import { channelName, findInsert, hasStrip, insertsFull, isAutomated, keyRefusal, laneOf, loadInsertParams, mixerOrder, moveInsert, removeInsert, removeLane, setInsertKey, setInsertMix, setInsertOn, setInsertParams, setInsertState, setLaneOn, type InsertPlace } from '../../state/mixer';
import { tempoOf } from '../../music/tempo';
import { macrosOf, mapParam, mapRefusal, setRange, unmap } from '../../state/macros';
import { hasBand, isBand, type Project } from '../../state/project';
import { listBuses, listChannels } from '../band/channels';
import { eqShape, levelCurve } from './curves';
import { clock } from '../projects/facts';
import { duck } from './catalog';
import { EqDisplay, FxMeter, LevelDisplay, NoiseDisplay, PitchDisplay } from './displays';
import { closeInsert, effectName, openInsert, preview, retryEffects, useFailure } from './inserts';
import { isEchoTime, noteOf, noteTimes } from './noteTimes';
import { ParamKnob } from './ParamKnob';
import { letGoOf, moveControl, showLine, useAutomation, useSwitch } from './useAutomation';
import { dropFxPreset, saveFxPreset, usePresets } from './presets';
import { tidy } from './values';
import { blends, targetsOf } from '../arrange/automation';
import './mixer.css';
import './effect.css';

/** How much of an effect is heard, for those that have no such control of their own. Made like theirs. */
const BLEND_DEF: ParamDef = { id: BLEND, name: 'Blend', min: 0, max: 100, def: 100, unit: '%', step: 1 };
const SWITCH_DEF: ParamDef = { id: SWITCH, name: 'On', min: 0, max: 1, def: 1, unit: '' };

/** The settings to load, with what the effect has learned from the sound, unless they bring something learned of their own. */
const withLearned = (e: EffectBase, params: Record<string, number>, now: Record<string, number>) => {
  const learned = e.params.filter((d) => d.hidden);
  return learned.some((d) => (params[d.id] ?? d.def) !== d.def) ? params : { ...params, ...Object.fromEntries(learned.map((d) => [d.id, now[d.id]])) };
};
const same = (a: Record<string, number>, b: Record<string, number>) => Object.keys(a).every((k) => a[k] === b[k]);

/** The two settings that are compared, by effect. They last until the page is closed. */
const slots = new Map<string, { active: 'A' | 'B'; A?: Record<string, number>; B?: Record<string, number> }>();

/** Everything about one effect: what it is doing, its controls, presets and comparison. */
export function EffectPanel({ place }: { place: InsertPlace }) {
  const { project: p } = useStudio();
  const { insert, channel } = place, effect = effectOf(insert.type), failure = useFailure(insert.id);
  const colour = [...listChannels(p), ...listBuses(p)].find((c) => c.id === channel)?.colour ?? 'var(--text)';
  return (
    <section className="fx-panel" aria-label={`${effectName(insert.type)} on ${channelName(p, channel)}`} style={{ '--c': colour } as CSSProperties} key={insert.id}>
      <header className="fx-head">
        <div><small>{channelName(p, channel)}</small><h2>{effectName(insert.type)}</h2></div>
        <button type="button" className="icon-btn" aria-label="Close the effect" title="Close" onClick={closeInsert}><IconX size={16} /></button>
      </header>
      {effect ? <Controls place={place} effect={effect} failure={failure} /> : <Unknown place={place} />}
    </section>
  );
}

function Unknown({ place }: { place: InsertPlace }) {
  const { api } = useStudio();
  return (
    <div className="fx-trouble" role="note">
      <p>This version of StageWrite does not have the effect "{place.insert.type}". The sound passes it unchanged, and its settings stay in the song for a version that has it.</p>
      <button type="button" className="btn" onClick={() => { api.update((q) => removeInsert(q, place.insert.id)); closeInsert(); }}><IconTrash size={13} />Remove it</button>
    </div>
  );
}

function Controls({ place: { insert, channel }, effect, failure }: { place: InsertPlace; effect: EffectBase; failure?: string }) {
  const { api, project: p, toast } = useStudio();
  const own = usePresets().effects[insert.type] ?? [];
  const [draft, setDraft] = useState<Record<string, number> | null>(null);
  const [naming, setNaming] = useState(false);
  const [mapping, setMapping] = useState(false);
  const [band, setBand] = useState(0);
  const [, redraw] = useState(0);
  const saved = fillParams(effect.params, insert.params), values = { ...saved, ...draft };

  /** What automation has no part in. A control that is recorded, or gives way to the hand, is taken care of there. */
  const remaining = (patch: Record<string, number>, tap: boolean) => Object.fromEntries(Object.entries(patch).filter(([id, v]) => { const d = effect.params.find((x) => x.id === id); return !d || !moveControl(api, channel, `fx:${insert.id}:${id}`, toUnit(d, v), tap, toast); }));
  const some = (patch: Record<string, number>) => Object.keys(patch).length > 0;
  const onShow = (patch: Record<string, number>) => {
    // Nothing at all is what a drag that is broken off says.
    if (!some(patch)) { effect.params.forEach((d) => letGoOf(channel, `fx:${insert.id}:${d.id}`)); show(patch); return; }
    const left = remaining(patch, false); if (some(left)) show(left);
  };
  const onCommit = (patch: Record<string, number>, key?: string) => { const left = remaining(patch, true); if (some(left)) commit(left, key); else setDraft(null); Object.keys(patch).forEach((id) => letGoOf(channel, `fx:${insert.id}:${id}`)); };
  const show = (patch: Record<string, number>) => { setDraft(patch); preview(setInsertParams(api.current(), insert.id, patch)); };
  const commit = (patch: Record<string, number>, key?: string) => { setDraft(null); const next = api.update((q) => setInsertParams(q, insert.id, patch), { key: key && `${key}-${insert.id}` }); preview(next); };
  const heldBy = (param: string) => isAutomated(p, channel, `fx:${insert.id}:${param}`);
  const all = [SWITCH_DEF, ...(blends(insert.type) ? [BLEND_DEF] : []), ...effect.params], lines = all.filter((d) => heldBy(d.id));
  const power = useSwitch(channel, `fx:${insert.id}:${SWITCH}`, insert.on, () => api.update((q) => setInsertOn(q, insert.id, !insert.on)));

  // After an undo the values may be those of the other side, and then that is the side being heard.
  const slot = slots.get(insert.id) ?? { active: 'A' as const };
  const rest = slot.active === 'A' ? 'B' : 'A', other = slot[rest];
  const advanced = useShows('advanced'), studio = useShows('studio'), kick = effect.id === 'compressor' ? kickFor(p, channel) : null;
  const active = other && slot[slot.active] && same(saved, other) && !same(saved, slot[slot.active]!) ? rest : slot.active;
  const compare = (to: 'A' | 'B') => {
    if (to === active) return;
    const next = { ...slot, [active]: saved, active: to };
    next[to] ??= saved;
    // A noise that was learned after the other side was left belongs to both.
    next[to] = withLearned(effect, next[to]!, saved);
    slots.set(insert.id, next);
    if (same(next[to]!, saved)) redraw((n) => n + 1); else api.update((q) => loadInsertParams(q, insert.id, next[to]!));
  };

  const load = (name: string, params: Record<string, number>) => { api.update((q) => loadInsertParams(q, insert.id, withLearned(effect, params, saved))); toast(`Loaded ${name}`); };
  const chosenIs = (params: Record<string, number>) => same(fillParams(effect.params, withLearned(effect, params, saved)), saved);
  const presets: MenuItem[] = [
    { id: 'default', label: 'Default settings', run: () => load('the default settings', {}) },
    ...(effect.presets ?? []).map((x, i): MenuItem => ({ id: `b${i}`, label: x.name, rule: i === 0, checked: chosenIs(x.params), run: () => load(x.name, x.params) })),
    ...own.map((x, i): MenuItem => ({ id: `u${i}`, label: x.name, hint: 'yours', rule: i === 0, checked: chosenIs(x.params), run: () => load(x.name, x.params) })),
    ...(effect.id === 'compressor' ? [{ id: 'duck', label: 'Duck under the kick', hint: kick ? channelName(p, kick.id) : undefined, rule: true, disabled: !kick || !!keyRefusal(p, insert.id, kick.id), why: kick ? keyRefusal(p, insert.id, kick.id) ?? undefined : 'add drums first', run: () => { api.update((q) => setInsertKey(loadInsertParams(q, insert.id, duck(kick!.kit)), insert.id, kick!.id)); toast(`${channelName(p, channel)} now steps back for the kick of ${channelName(p, kick!.id)}`); } }] : []),
    { id: 'save', label: 'Save these settings', rule: true, run: () => setNaming(true) },
    ...(own.length ? [{ id: 'drop', label: 'Delete a preset', items: own.map((x, i): MenuItem => ({ id: `d${i}`, label: x.name, danger: true, run: () => { dropFxPreset(insert.type, x.name); toast(`Deleted the preset ${x.name}`, { label: 'Undo', run: () => saveFxPreset(insert.type, x.name, x.params) }); } })) }] : []),
  ];
  const chosen = [...(effect.presets ?? []), ...own].find((x) => chosenIs(x.params))?.name;
  const more: MenuItem[] = [
    { id: 'macro', label: 'Add a control to a macro', disabled: !effect.params.some((d) => !d.hidden && !d.options), why: 'this effect has no control that turns', run: () => setMapping(true) },
    { id: 'auto-show', label: 'Show automation of', items: all.filter((d) => targetsOf(p, channel).some((t) => t.id === `fx:${insert.id}:${d.id}`)).map((d) => ({ id: d.id, label: d.group && /\d$/.test(d.group) ? `${d.group}, ${d.name}` : d.name, run: () => showLine(p.id, channel, `fx:${insert.id}:${d.id}`) })) },
    ...(lines.length ? [
      { id: 'auto-off', label: 'Turn its automation off', run: () => api.update((q) => lines.reduce((n, d) => { const l = laneOf(n, channel, `fx:${insert.id}:${d.id}`); return l ? setLaneOn(n, l.id, false) : n; }, q)) },
      { id: 'auto-drop', label: 'Delete its automation', danger: true, run: () => api.update((q) => lines.reduce((n, d) => { const l = laneOf(n, channel, `fx:${insert.id}:${d.id}`); return l ? removeLane(n, l.id) : n; }, q)) },
    ] : []),
    { id: 'move', label: 'Move to channel', items: mixerOrder(p).filter((c) => c !== channel).map((c) => ({ id: c, label: channelName(p, c), disabled: insertsFull(p, c), why: 'no room for more effects', run: () => { api.update((q) => moveInsert(q, insert.id, c, Infinity)); if (findInsert(api.current(), insert.id)?.channel === c) openInsert(c, insert.id); } })) },
    { id: 'remove', label: 'Remove effect', danger: true, rule: true, run: () => { api.update((q) => removeInsert(q, insert.id)); closeInsert(); } },
  ];

  const shape = eqShape(effect.id), levels = levelCurve(effect.id), bands = shape?.bands;
  const knob = (d: ParamDef) => <Turn key={d.id} def={d} channel={channel} insert={insert.id} value={saved[d.id]} onPreview={(v) => show({ [d.id]: v })} onCommit={(v, key) => commit({ [d.id]: v }, key)} />;
  // The song may change its tempo on the way. The one it starts with is used.
  const control = (d: ParamDef) => (isEchoTime(effect.id, d) ? (
    <span key={d.id} className="fx-note">
      {knob(d)}
      <select className="select" aria-label={`${d.name} as a note at ${p.bpm} BPM`} value={noteOf(saved[d.id], p.bpm, d)} disabled={isAutomated(p, channel, `fx:${insert.id}:${d.id}`)} onChange={(e) => { const n = noteTimes(p.bpm, d).find((x) => x.label === e.target.value); if (n) commit({ [d.id]: n.ms }); }}>
        {!noteOf(saved[d.id], p.bpm, d) && <option value="">Free</option>}
        {noteTimes(p.bpm, d).map((n) => <option key={n.label}>{n.label}</option>)}
      </select>
    </span>
  ) : knob(d));
  const shown = bands ? effect.params.filter((d) => !/\d$/.test(d.id) || d.id.endsWith(String(band + 1))) : effect.params.filter((d) => !d.hidden && !(d.id === 'highcut' && effect.id === 'compressor' && !insert.side && saved.highcut === d.def));
  const groups = [...new Set(shown.map((d) => (bands && /\d$/.test(d.id) ? `Band ${band + 1}` : d.group ?? '')))].map((name) => ({ name, defs: shown.filter((d) => (bands && /\d$/.test(d.id) ? `Band ${band + 1}` : d.group ?? '') === name) }));
  return (
    <>
      {failure && (
        <div className="fx-trouble" role="alert">
          <p>This effect could not run, so the sound passes it unchanged. {failure}</p>
          <button type="button" className="btn" onClick={retryEffects}>Try again</button>
        </div>
      )}
      <div className="fx-bar">
        <Switch checked={power.on} label="On" desc={power.held} onChange={power.press} />
        {advanced && <Seg label="Compare two settings" value={active} options={[{ value: 'A', label: 'A' }, { value: 'B', label: 'B' }]} onChange={compare} />}
        <MenuButton className="btn fx-presets" label={`Presets${chosen ? `: ${chosen}` : ''}`} items={presets}><span>{chosen ?? 'Presets'}</span></MenuButton>
        <MenuButton label="More about this effect" items={more}><IconMore size={16} /></MenuButton>
      </div>
      {naming && <SaveAs label="Name of the preset" onDone={(name) => { setNaming(false); if (name && !saveFxPreset(insert.type, name, saved)) toast('The browser would not keep the preset. It is there until the page closes.'); }} />}
      <div className="fx-view" data-off={!power.on || undefined}>
        {shape && <EqDisplay insert={insert} channel={channel} params={values} shape={shape} selected={bands ? band : undefined} onSelect={bands ? setBand : undefined} held={heldBy} onPreview={onShow} onCommit={onCommit} />}
        {effect.id === 'denoise' && <Learn insert={insert} channel={channel} params={saved} />}
        {levels ? <LevelDisplay effect={effect} insert={insert} channel={channel} params={values} curve={levels} /> : effect.id === 'tune' ? <PitchDisplay insert={insert} channel={channel} /> : effect.meter && <FxMeter effect={effect} insert={insert} channel={channel} />}
        {effect.sidechain && (studio || insert.side) && <Sidechain insert={insert} channel={channel} />}
        {bands && <Seg label="Band" value={band} options={Array.from({ length: bands }, (_, i) => ({ value: i, label: i + 1 }))} onChange={setBand} />}
        {effect.id.startsWith(PLUGIN) && <PluginWindow insert={insert} channel={channel} name={effect.name} />}
        {groups.map((g) => (
          <fieldset key={g.name} className="fx-group">
            {g.name && <legend>{g.name}</legend>}
            {g.defs.map(control)}
          </fieldset>
        ))}
        {/* Shown at any level once it is in use, or nobody would know why the effect is heard only in part. */}
        {blends(insert.type) && (studio || insert.mix !== undefined || heldBy(BLEND)) && (
          <fieldset className="fx-group">
            <legend>Effect and input</legend>
            <Turn def={BLEND_DEF} channel={channel} insert={insert.id} value={(insert.mix ?? 1) * 100} onPreview={(v) => preview(setInsertMix(api.current(), insert.id, v / 100))} onCommit={(v, key) => preview(api.update((q) => setInsertMix(q, insert.id, v / 100), { key: key && `${key}-${insert.id}` }))} />
          </fieldset>
        )}
      </div>
      <Macros place={{ insert, channel }} effect={effect} adding={mapping} onAdded={() => setMapping(false)} />
      <p className="fx-about">{effect.about}{pluginOf(effect.id) && ` Plugin ${pluginOf(effect.id)!.plugin.version} by ${pluginOf(effect.id)!.plugin.vendor}, ${pluginOf(effect.id)!.plugin.licence} licence.`}{lines.length > 0 && ` Automated: ${lines.map((d) => d.name).join(', ')}.`}</p>
    </>
  );
}

/** The window that a hosted plugin draws itself. What is changed in it is kept in the song when the pointer or key is let go. */
function PluginWindow({ insert, channel, name }: { insert: Insert; channel: string; name: string }) {
  const { api } = useStudio(), box = useRef<HTMLDivElement>(null), node = useRef<FxNode | undefined>(undefined);
  const [state, setState] = useState<'waiting' | 'open' | 'none'>('waiting'), id = insert.id;
  useEffect(() => {
    let gone = false, timer: ReturnType<typeof setTimeout>;
    // The plugin runs once the sound does, and is made anew when the sound is.
    const look = async () => {
      const at = engine.effectNode(channel, id);
      if (at !== node.current) {
        node.current = at;
        const view = await at?.plugin?.open().catch(() => null);
        if (gone) { at?.plugin?.close(); return; }
        box.current?.replaceChildren(...(view ? [view] : []));
        setState(view ? 'open' : at ? 'none' : 'waiting');
      }
      timer = setTimeout(() => void look(), 250);
    };
    void look();
    return () => { gone = true; clearTimeout(timer); node.current?.plugin?.close(); node.current = undefined; };
  }, [channel, id]);
  const keep = async () => {
    const now = await node.current?.plugin?.read().catch(() => null);
    if (!now) return;
    const params = Object.fromEntries(Object.entries(now.params).filter(([k]) => !now.held.includes(k)));
    api.update((p) => { const i = findInsert(p, id)?.insert; return !i || Object.entries(params).every(([k, v]) => i.params[k] === v) && JSON.stringify(i.state ?? null) === JSON.stringify(now.state ?? null) ? p : setInsertState(p, id, params, now.state); }, { key: `plugin-${id}` });
  };
  return (
    <div className="fx-plugin">
      <div ref={box} role="group" aria-label={`Window of ${name}`} onPointerUp={() => void keep()} onKeyUp={() => void keep()} />
      {state === 'waiting' && <p className="muted">The plugin draws its own window here once the song has played.</p>}
    </div>
  );
}

/** The macro knobs of the channel that move this effect, and how far. */
function Macros({ place: { insert, channel }, effect, adding, onAdded }: { place: Pick<InsertPlace, 'insert' | 'channel'>; effect: EffectBase; adding: boolean; onAdded: () => void }) {
  const { api, project: p, toast } = useStudio(), all = macrosOf(p, channel);
  const turns = effect.params.filter((d) => !d.hidden && !d.options), free = turns.filter((d) => !all.some((m) => m.maps.some((x) => x.insert === insert.id && x.param === d.id)));
  const [param, setParam] = useState(''), [macro, setMacro] = useState('');
  const want = free.some((d) => d.id === param) ? param : free[0]?.id ?? '', onto = all.some((m) => m.id === macro) ? macro : null;
  const add = () => { const why = mapRefusal(api.current(), channel, onto, insert.id, want); if (why) { toast(why); return; } preview(api.update((q) => mapParam(q, channel, onto, insert.id, want))); onAdded(); };
  const label = (d: ParamDef) => (d.group && /\d$/.test(d.group) ? `${d.group}, ${d.name}` : d.name);
  return (
    <>
      {all.flatMap((m) => m.maps.filter((x) => x.insert === insert.id).flatMap((x) => {
        const d = effect.params.find((q) => q.id === x.param);
        if (!d) return [];
        const end = (at: 'from' | 'to', name: string) => { const change = (v: number) => (q: typeof p) => setRange(q, channel, m.id, insert.id, d.id, { [at]: toUnit(d, v) }); return <ParamKnob def={{ ...d, id: `${m.id}-${d.id}-${at}`, name }} value={fromUnit(d, x[at])} onPreview={(v) => preview(change(v)(api.current()))} onCommit={(v, key) => preview(api.update(change(v), { key }))} />; };
        return [
          <fieldset key={`${m.id}-${d.id}`} className="fx-group fx-macro">
            <legend>{m.name} moves {label(d)}</legend>
            {end('from', 'At 0%')}{end('to', 'At 100%')}
            <button type="button" className="icon-btn" aria-label={`Take ${label(d)} off ${m.name}`} title="Take it off the macro" onClick={() => api.update((q) => unmap(q, channel, m.id, insert.id, d.id))}><IconX size={14} /></button>
          </fieldset>,
        ];
      }))}
      {adding && (
        <form className="fx-map" aria-label="Add a control to a macro" onSubmit={(e) => { e.preventDefault(); if (want) add(); }}>
          <label><span>Control</span><select className="select" autoFocus value={want} onChange={(e) => setParam(e.target.value)}>{free.map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}</select></label>
          <label><span>Macro</span><select className="select" value={onto ?? ''} onChange={(e) => setMacro(e.target.value)}><option value="">A new one</option>{all.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <span><button type="submit" className="btn" disabled={!want}>Add</button><button type="button" className="btn" onClick={onAdded}>Cancel</button></span>
        </form>
      )}
    </>
  );
}

/** Lets the noise reduction hear the noise by itself, from the loop or from the quietest passage of the track. */
function Learn({ insert, channel, params }: { insert: Insert; channel: string; params: Record<string, number> }) {
  const { api, project: p, toast } = useStudio(), loop = useUi((s) => s.loopRegion);
  const [job, setJob] = useState<{ share: number; stop: AbortController } | null>(null);
  const known = knowsNoise(params), alone = isBand(channel) || p.tracks.some((t) => t.id === channel);
  const learn = async () => {
    const stop = new AbortController(), was = api.current();
    setJob({ share: 0, stop });
    try {
      const { learnFrom } = await import('./learnNoise');
      const found = await learnFrom(was, insert.id, loop, { signal: stop.signal, onProgress: (share) => setJob((j) => j && { ...j, share }) });
      if (stop.signal.aborted) return;
      if (api.current().id !== was.id || !findInsert(api.current(), insert.id)) { toast('The noise was learned, but its effect is not in the open song any more.'); return; }
      api.update((q) => setInsertParams(q, insert.id, found.params));
      toast(`Learned the noise at ${clock(found.at)}. Its level is ${Math.round(found.level)} dB.`);
    } catch (e) { if (!stop.signal.aborted) toast(e instanceof Error ? e.message : 'The noise could not be learned.', undefined, true); } finally { setJob(null); }
  };
  const t = tempoOf(p);
  return (
    <div className="fx-learn">
      <NoiseDisplay params={params} />
      {alone && (job
        ? <button type="button" className="btn" onClick={() => job.stop.abort()}>Stop listening, {Math.round(job.share * 100)}%</button>
        : <button type="button" className="btn" onClick={() => void learn()}>{known ? 'Learn the noise again' : 'Learn the noise'}</button>)}
      <small>{!alone ? 'A noise is learned on the track that has it. Here, load a preset that brings one, or put this effect on the track.' : loop ? `Listens to the loop, from ${clock(t.seconds(loop.start))} to ${clock(t.seconds(loop.end))}. Nothing but the noise should sound there.` : 'Finds the quietest half second of this track. To choose the place yourself, loop a passage where nothing but the noise sounds.'}</small>
    </div>
  );
}

/** The channel with the kick: a track that is called so, or else the first kit. */
function kickFor(p: Project, channel: string): { id: string; kit: boolean } | null {
  const others = p.tracks.filter((t) => t.id !== channel), own = others.find((t) => /\bkick/i.test(t.name));
  if (own) return { id: own.id, kit: false };
  const kit = hasBand(p, 'drums') && p.playback.drumsOn && channel !== 'drums' ? 'drums' : others.find((t) => t.kind === 'drum')?.id;
  return kit ? { id: kit, kit: true } : null;
}

/** Which channel moves the effect: its own, or another, as when a kick makes the bass step back. */
function Sidechain({ insert, channel }: { insert: Insert; channel: string }) {
  const { api, project: p } = useStudio(), { side } = insert;
  const choices = mixerOrder(p).filter((id) => id !== 'master' && id !== channel).map((id) => ({ id, name: channelName(p, id), why: keyRefusal(p, insert.id, id) }));
  const gone = side !== undefined && !hasStrip(p, side);
  // Everything else is turned down by the other channel. A vocoder is played by it.
  const spoken = insert.type === 'vocoder';
  return (
    <label className="fx-side">
      <span>{spoken ? 'Sidechain: what speaks' : 'Sidechain: moved by'}</span>
      <select className="select" value={side ?? ''} onChange={(e) => api.update((q) => setInsertKey(q, insert.id, e.target.value || null))}>
        <option value="">{spoken ? 'The built-in synthesiser' : 'Its own sound'}</option>
        {gone && <option value={side}>A channel that is gone</option>}
        {choices.map((c) => <option key={c.id} value={c.id} disabled={!!c.why} title={c.why ?? undefined}>{c.name}</option>)}
      </select>
      <small>{side && !gone ? spoken ? `The voice here makes ${channelName(p, side)} speak, taken before its fader, also while it is muted. Mute it to hear only the vocoder.` : `Follows ${channelName(p, side)} before its fader, also while it is muted.` : spoken ? 'Choose another channel, such as a synth that plays chords, to make that one speak.' : 'Choose another channel to make this one step back when that one plays.'}</small>
    </label>
  );
}

/** One control of the effect, in the hand or on its line. */
function Turn({ def: d, channel, insert, value, onPreview, onCommit }: { def: ParamDef; channel: string; insert: string; value: number; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void }) {
  const target = `fx:${insert}:${d.id}`, line = useAutomation(channel, target), now = line.value === null ? value : d.options ? Math.round(fromUnit(d, line.value)) : tidy(d, fromUnit(d, line.value));
  const set = (v: number, key?: string) => { if (!line.tap(toUnit(d, v))) onCommit(v, key); };
  return d.options ? <Choice def={d} value={now} held={line.held} onChange={set} />
    : <ParamKnob def={d} value={now} held={line.held} learn={`${channel}|${target}`} onPreview={(v) => { if (!line.move(toUnit(d, v))) onPreview(v); }} onCommit={set} onLetGo={line.letGo} />;
}

/** A control with names instead of numbers. */
function Choice({ def: d, value, held, onChange }: { def: ParamDef; value: number; held?: string; onChange: (v: number) => void }) {
  const options = d.options!.map((label, i) => ({ value: d.min + i, label }));
  const few = options.length <= 3 && options.every((o) => o.label.length < 12) && options.reduce((n, o) => n + o.label.length, 0) < 23;
  return (
    <div className="param-choice">
      <span className="param-name" aria-hidden>{d.name}</span>
      {held ? <span className="param-held" title={held}>Auto</span>
        : few ? <Seg label={d.name} value={Math.round(value)} options={options} onChange={onChange} />
          : <select className="select" aria-label={d.name} value={Math.round(value)} onChange={(e) => onChange(Number(e.target.value))}>{options.map((o) => <option key={o.value} value={o.value}>{formatParam(d, o.value)}</option>)}</select>}
    </div>
  );
}

/** A line to type a name in. */
export function SaveAs({ label, onDone }: { label: string; onDone: (name: string | null) => void }) {
  const [name, setName] = useState('');
  return (
    <form className="save-as" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onDone(name.trim()); }}>
      <input className="input" aria-label={label} placeholder={label} maxLength={40} autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone(null); } }} />
      <button type="submit" className="btn" disabled={!name.trim()}>Save</button>
      <button type="button" className="icon-btn" aria-label="Do not save" title="Cancel" onClick={() => onDone(null)}><IconX size={14} /></button>
    </form>
  );
}
