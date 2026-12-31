import type { CSSProperties } from 'react';
import { setUi, useStudio, useUi } from '../../app/studio';
import { useLayout } from '../../app/layout';
import { IconX } from '../../components/Icons';
import { MenuButton } from '../../components/Menu';
import { laneOf, removeLane, setLaneOn } from '../../state/mixer';
import type { Channel } from '../band/channels';
import type { Target } from './automation';
import { MODES, modeItems, useMode, useWriting } from '../mixer/useAutomation';
import { stretchItems } from './stretch';
import { chooseTarget } from './view';

/** The head of a row while automation is shown: which control its line moves, and whether it does. */
export function AutomationHead({ channel: c, target, targets, selected }: { channel: Channel; target: string; targets: readonly Target[]; selected: boolean }) {
  const { api, project: p } = useStudio(), lane = laneOf(p, c.id, target), groups = [...new Set(targets.map((t) => t.group))], mode = useMode(c.id), writing = useWriting(c.id), loop = useUi((s) => s.loopRegion), phone = useLayout() === 'phone';
  const used = (id: string) => (laneOf(p, c.id, id) ? ' •' : '');
  return (
    <div className={`arr-head auto ${selected ? 'selected' : ''}`} style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={c.name} data-channel={c.id}>
      <i className="arr-head-colour" />
      <button type="button" className="arr-head-name" aria-pressed={selected} onClick={() => { if (c.kind !== 'bus') setUi({ trackId: c.id }); }}><span>{c.name}</span></button>
      <span className="arr-ms">
        <button type="button" className="ms" aria-pressed={!!lane?.on} disabled={!lane} aria-label={`Use this automation of ${c.name}`} title={lane ? 'Use this line, or leave the control alone' : 'Nothing is drawn yet'} onClick={() => api.update((prev) => setLaneOn(prev, lane!.id, !lane!.on))}>A</button>
        <button type="button" className="ms" disabled={!lane} aria-label={`Clear this automation of ${c.name}`} title="Take this line away" onClick={() => api.update((prev) => removeLane(prev, lane!.id))}><IconX size={11} /></button>
      </span>
      <select className="select arr-auto-target" value={target} aria-label={`Control to automate on ${c.name}`} onChange={(e) => chooseTarget(p.id, c.id, e.target.value)}>
        {groups.map((g) => <optgroup key={g} label={g}>{targets.filter((t) => t.group === g).map((t) => <option key={t.id} value={t.id}>{t.name}{used(t.id)}</option>)}</optgroup>)}
      </select>
      <MenuButton className={`arr-auto-mode ${mode === 'read' ? '' : 'on'} ${writing ? 'writing' : ''}`} label={`Automation of ${c.name}: ${mode}. Keep moves, copy and clear`} title="What moving a fader or knob of this channel does while the song plays" items={[...modeItems(api, [c.id], mode), ...(phone && lane ? [
        { id: 'on', label: lane.on ? 'Turn the line off' : 'Turn the line on', rule: true, run: () => api.update((prev) => setLaneOn(prev, lane.id, !lane.on)) },
        { id: 'delete-line', label: 'Delete the line', danger: true, run: () => api.update((prev) => removeLane(prev, lane.id)) },
      ] : []), ...stretchItems(api, c.id, target, loop && { ...loop, name: 'the loop' })]}>{MODES.find((m) => m.id === mode)!.name}</MenuButton>
    </div>
  );
}
