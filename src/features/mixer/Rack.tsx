import { useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { effectOf } from '../../audio/fx/registry';
import type { ParamDef } from '../../audio/fx/types';
import { useShows, useStudio, useUi } from '../../app/studio';
import { IconMore, IconPlus } from '../../components/Icons';
import { MenuButton, MenuPopup, type MenuItem } from '../../components/Menu';
import { macrosOf, mappedParam, removeMacro, renameMacro, turnMacro } from '../../state/macros';
import { DAW_LIMITS, SWITCH, type Insert, type Macro, type Send } from '../../state/daw';
import { addBus, addInserts, addSend, channelName, insertsFull, mixerOrder, moveInsert, newBus, removeInsert, removeSend, routeRefusal, setInsertOn, setOutput, setSend, stripOf } from '../../state/mixer';
import { Fader } from '../band/Fader';
import { dbLabel } from '../band/taper';
import type { useChannelActions } from '../band/useChannelActions';
import { SaveAs } from './EffectPanel';
import { EffectPicker } from './EffectPicker';
import { VocalPresetButton } from './VocalPresets';
import { DRAG_INSERT, DRAG_RECIPES, effectName, freshEffect, fromRecipes, openInsert, preview, readRecipes, useFailure } from './inserts';
import { ParamKnob } from './ParamKnob';
import { showLine, useAutomation, useSwitch } from './useAutomation';

type Actions = ReturnType<typeof useChannelActions>;
const accepts = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_INSERT) || e.dataTransfer.types.includes(DRAG_RECIPES);

/** Effects, sends and output of a channel, from top to bottom as the sound goes through them. */
export function Rack({ id, name, actions }: { id: string; name: string; actions: Actions }) {
  const { api, project: p, toast } = useStudio();
  const strip = stripOf(p, id), macros = macrosOf(p, id), master = id === 'master';
  const list = useRef<HTMLOListElement>(null), advanced = useShows('advanced');
  const [gap, setGap] = useState<number | null>(null);
  const [said, setSaid] = useState('');

  const add = (type: string) => { const inserts = freshEffect(api.current(), id, type); api.update((q) => addInserts(q, id, inserts)); openInsert(id, inserts[0].id); };
  const place = (e: DragEvent) => { const slots = [...list.current!.querySelectorAll<HTMLElement>('.slot')], i = slots.findIndex((s) => { const r = s.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }); return i < 0 ? slots.length : i; };
  const drop = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    const at = place(e), moved = e.dataTransfer.getData(DRAG_INSERT), fresh = fromRecipes(readRecipes(e.dataTransfer.getData(DRAG_RECIPES)));
    setGap(null);
    if (moved) api.update((q) => moveInsert(q, moved, id, at)); else if (fresh.length) api.update((q) => addInserts(q, id, fresh, at));
  };
  /** Move with the keyboard, keep the focus and say where it went. */
  const shift = (i: Insert, index: number, by: number) => {
    const to = index + by;
    if (to < 0 || to >= strip.inserts.length) return;
    api.update((q) => moveInsert(q, i.id, id, by > 0 ? to + 1 : to));
    setSaid(`${effectName(i.type)} is now ${to + 1} of ${strip.inserts.length}`);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-insert="${i.id}"] .slot-name`)?.focus());
  };

  const busItems = (run: (bus: string) => void, current?: string): MenuItem[] => p.buses.filter((b) => b.id !== id).map((b) => { const why = routeRefusal(p, id, b.id); return { id: b.id, label: b.name, checked: current === undefined ? undefined : current === b.id, disabled: !!why, why: why ?? undefined, run: () => run(b.id) }; });
  const sends = strip.sends.filter((s) => p.buses.some((b) => b.id === s.bus));
  const sendTo = (bus: string) => api.update((q) => addSend(q, id, bus));
  /** A bus for this send, with its effect in place, so that something is heard at once. The sound itself comes from the channel, so the bus has none of it. */
  const sendNew = (name?: string, type?: string) => {
    const bus = newBus(api.current(), name), inserts = type ? fromRecipes([{ type, params: { mix: 100 } }]) : [];
    api.update((q) => addSend(addInserts(addBus(q, bus), bus.id, inserts), id, bus.id));
  };
  const noBus = { disabled: actions.busesFull || sends.length >= DAW_LIMITS.sends, why: actions.busesFull ? `a song holds up to ${DAW_LIMITS.buses} buses` : `a channel holds up to ${DAW_LIMITS.sends} sends` };
  const outputs: MenuItem[] = [
    { id: 'master', label: 'Master', checked: strip.output === 'master', run: () => api.update((q) => setOutput(q, id, 'master')) },
    ...busItems((bus) => { const why = routeRefusal(api.current(), id, bus); if (why) toast(why); else api.update((q) => setOutput(q, id, bus)); }, strip.output),
    { id: 'new', label: 'New bus', rule: true, disabled: actions.busesFull, why: `a song holds up to ${DAW_LIMITS.buses} buses`, run: () => { actions.createBus(id); } },
  ];
  return (
    <div className={`rack ${gap !== null ? 'over' : ''}`} onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); setGap(place(e)); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setGap(null); }} onDrop={drop}>
      <VocalPresetButton channel={id} compact />
      <ol className="slots" ref={list} aria-label={`Effects on ${name}`}>
        {strip.inserts.map((i, n) => <Slot key={i.id} insert={i} index={n} count={strip.inserts.length} channel={id} gap={gap === n ? 'above' : gap === n + 1 && n === strip.inserts.length - 1 ? 'below' : ''} onShift={(by) => shift(i, n, by)} />)}
      </ol>
      <EffectPicker label={`Add an effect to ${name}`} full={insertsFull(p, id) ? `A channel holds up to ${DAW_LIMITS.inserts} effects` : undefined} onPick={add} />
      {macros.length > 0 && <ul className="macros" aria-label={`Macros of ${name}`}>{macros.map((m) => <MacroKnob key={m.id} macro={m} channel={id} />)}</ul>}
      {!master && (
        <>
          {sends.length > 0 && <ul className="sends" aria-label={`Sends of ${name}`}>{sends.map((s) => <SendRow key={s.bus} send={s} channel={id} name={name} />)}</ul>}
          <MenuButton className="rack-add" label={`Add a send to ${name}`} title="Send a part of this channel to a bus" items={[
            ...busItems(sendTo).map((m) => (sends.some((s) => s.bus === m.id) ? { ...m, disabled: true, why: 'already sends there' } : sends.length >= DAW_LIMITS.sends ? { ...m, disabled: true, why: `a channel holds up to ${DAW_LIMITS.sends} sends` } : m)),
            { id: 'reverb', label: 'New reverb', rule: true, ...noBus, run: () => sendNew('Reverb', 'reverb') },
            { id: 'echo', label: 'New echo', ...noBus, run: () => sendNew('Echo', 'delay') },
            { id: 'new', label: 'Empty bus', ...noBus, run: () => sendNew() },
          ]}><IconPlus size={12} />Send</MenuButton>
          {(advanced || strip.output !== 'master') && <MenuButton className="rack-out" label={`Output of ${name}: ${channelName(p, strip.output)}`} title="Where this channel goes" items={outputs}><small>To</small><span>{channelName(p, strip.output)}</span></MenuButton>}
        </>
      )}
      <span className="sr-only" role="status">{said}</span>
    </div>
  );
}

function Slot({ insert: i, index, count, channel, gap, onShift }: { insert: Insert; index: number; count: number; channel: string; gap: string; onShift: (by: number) => void }) {
  const { api, project: p } = useStudio();
  const { on, held, press } = useSwitch(channel, `fx:${i.id}:${SWITCH}`, i.on, () => api.update((q) => setInsertOn(q, i.id, !i.on)));
  const open = useUi((s) => s.insertId === i.id && s.trackId === channel);
  const failure = useFailure(i.id), known = !!effectOf(i.type), name = effectName(i.type);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const trouble = !known ? `${name} is not part of this version. The sound passes it unchanged.` : failure ? `${name} could not run: ${failure}` : '';
  const remove = () => api.update((q) => removeInsert(q, i.id));
  const items: MenuItem[] = [
    { id: 'open', label: 'Open', run: () => openInsert(channel, i.id) },
    { id: 'on', label: on ? 'Bypass' : 'Turn on', disabled: !!held, why: held, run: press },
    { id: 'up', label: 'Move up', rule: true, disabled: index === 0, hint: 'Alt ↑', run: () => onShift(-1) },
    { id: 'down', label: 'Move down', disabled: index === count - 1, hint: 'Alt ↓', run: () => onShift(1) },
    { id: 'to', label: 'Move to channel', items: mixerOrder(p).filter((c) => c !== channel).map((c) => ({ id: c, label: channelName(p, c), disabled: insertsFull(p, c), why: 'no room for more effects', run: () => api.update((q) => moveInsert(q, i.id, c, Infinity)) })) },
    { id: 'remove', label: 'Remove', hint: 'Del', danger: true, rule: true, run: remove },
  ];
  const key = (e: KeyboardEvent) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); onShift(e.key === 'ArrowUp' ? -1 : 1); }
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault(); e.stopPropagation();
      const slots = [...e.currentTarget.closest('.slots')!.querySelectorAll<HTMLElement>('.slot-name')], next = slots[index + 1] ?? slots[index - 1] ?? e.currentTarget.closest('.rack')!.querySelector<HTMLElement>('.rack-add');
      remove();
      next?.focus();
    }
  };
  const context = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : r); };
  return (
    <li className={`slot ${gap && `gap-${gap}`}`} data-insert={i.id} data-off={!i.on || undefined} data-trouble={!!trouble || undefined} draggable onContextMenu={context}
      onDragStart={(e) => { e.dataTransfer.setData(DRAG_INSERT, i.id); e.dataTransfer.effectAllowed = 'move'; }}>
      <button type="button" className="slot-on" aria-pressed={on} aria-disabled={held ? true : undefined} aria-label={`${name} on`} title={held ?? (on ? 'Bypass' : 'Turn on')} onClick={press}><i /></button>
      <button type="button" className="slot-name" aria-current={open || undefined} title={trouble || `${name}. Drag to reorder, Del to remove`} onClick={() => openInsert(channel, i.id)} onKeyDown={key}>{name}{trouble && <span className="sr-only">. {trouble}</span>}</button>
      {menu && <MenuPopup items={items} anchor={menu} label={`${name} menu`} onClose={() => setMenu(null)} />}
    </li>
  );
}

/** One knob for several controls. Its menu names them and leads to their effects, where the ranges are set. */
export function MacroKnob({ macro: m, channel }: { macro: Macro; channel: string }) {
  const { api, project: p } = useStudio();
  const [naming, setNaming] = useState(false);
  const def: ParamDef = { id: `macro-${m.id}`, name: m.name, min: 0, max: 100, def: 50, unit: '%' };
  const moves = m.maps.flatMap((x) => { const t = mappedParam(p, channel, x); return t ? [{ id: `${x.insert}:${x.param}`, label: `${effectName(t.insert.type)}, ${t.def.name}`, run: () => openInsert(channel, x.insert) }] : []; });
  return (
    <li className="macro">
      {naming ? <SaveAs label="Name of the macro" onDone={(name) => { setNaming(false); if (name) api.update((q) => renameMacro(q, channel, m.id, name)); }} />
        : <ParamKnob def={def} value={m.value * 100} onPreview={(v) => preview(turnMacro(api.current(), channel, m.id, v / 100))} onCommit={(v, key) => preview(api.update((q) => turnMacro(q, channel, m.id, v / 100), { key }))} />}
      <MenuButton className="macro-more" label={`More about the macro ${m.name}`} title={`Moves ${moves.map((x) => x.label).join('; ')}`} items={[
        { id: 'moves', label: 'What it moves', items: moves },
        { id: 'name', label: 'Rename', run: () => setNaming(true) },
        { id: 'remove', label: 'Remove macro', danger: true, rule: true, run: () => api.update((q) => removeMacro(q, channel, m.id)) },
      ]}><IconMore size={12} /></MenuButton>
    </li>
  );
}

function SendRow({ send: s, channel, name }: { send: Send; channel: string; name: string }) {
  const { api, project: p } = useStudio();
  const bus = channelName(p, s.bus), line = useAutomation(channel, `send:${s.bus}`), now = line.value ?? s.level;
  const [draft, setDraft] = useState<number | null>(null);
  const swap = () => api.update((q) => setSend(q, channel, s.bus, { pre: !s.pre }));
  return (
    <li className="send" data-learn={`${channel}|send:${s.bus}`} style={{ '--c': `var(--track-${p.buses.find((b) => b.id === s.bus)?.colour ?? 0})` } as React.CSSProperties}>
      <MenuButton className="send-name" label={`Send of ${name} to ${bus}`} title={`${bus}: ${dbLabel(draft ?? now)} dB${line.automated ? ', automated' : ''}`} items={[
        { id: 'pre', label: 'Before the fader', checked: s.pre, run: swap },
        { id: 'line', label: 'Show its automation', run: () => showLine(p.id, channel, `send:${s.bus}`) },
        { id: 'remove', label: 'Remove send', danger: true, rule: true, run: () => api.update((q) => removeSend(q, channel, s.bus)) },
      ]}>{bus}</MenuButton>
      <button type="button" className="send-pre" aria-pressed={s.pre} aria-label={`Send to ${bus} before the fader`} title={s.pre ? 'Taken before the fader, so the level of the channel does not change it' : 'Taken after the fader, so it follows the level of the channel'} onClick={swap}>{s.pre ? 'pre' : 'post'}</button>
      <Fader value={now} reset={0.5} label={`${name} send to ${bus}`} held={line.held} onShow={setDraft} onLetGo={line.letGo} onPreview={(v) => { if (!line.move(v)) preview(setSend(api.current(), channel, s.bus, { level: v })); }} onCommit={(v, key) => { if (!line.tap(v)) api.update((q) => setSend(q, channel, s.bus, { level: v }), { key }); }} />
    </li>
  );
}
