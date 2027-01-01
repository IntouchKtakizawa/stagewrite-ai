// The finish of a song: one choice in place of the mastering tools, and the same one wherever it is offered.
import type { Studio } from '../../app/studio';
import type { MenuItem } from '../../components/Menu';
import { replaceInserts, setMasterStyle, stripOf } from '../../state/mixer';
import type { Project } from '../../state/project';
import { fromRecipes } from './inserts';
import { MASTER_PRESETS, masterChain } from './masterPresets';

export const OWN = 'own', NONE = 'none';
const shape = (list: readonly { type: string }[]) => list.map((i) => i.type).join();
/** How far a limiter is driven and where it stops are for the user to set. A finish keeps its name when they are changed. */
const FREE: ReadonlySet<string> = new Set(['limiter gain', 'limiter ceiling']);
/** The finish that the master has now, by its effects and their values. */
export function finishOf(p: Project): string {
  const chain = stripOf(p, 'master').inserts;
  if (!chain.length) return NONE;
  return MASTER_PRESETS.find((x) => shape(masterChain(x)) === shape(chain) && masterChain(x).every((r, i) => Object.entries(r.params ?? {}).every(([k, v]) => FREE.has(`${r.type} ${k}`) || chain[i].params[k] === v)))?.id ?? OWN;
}
export function finishName(p: Project): string {
  const now = finishOf(p);
  return MASTER_PRESETS.find((x) => x.id === now)?.name ?? (now === OWN ? 'Own mastering' : p.master.style === 'classic' ? 'Classic' : 'No finish');
}
export function chooseFinish({ api, toast }: Pick<Studio, 'api' | 'toast'>, id: string) {
  const preset = MASTER_PRESETS.find((x) => x.id === id);
  const next = api.update((q) => (preset ? setMasterStyle(replaceInserts(q, 'master', fromRecipes(masterChain(preset))), 'clean') : replaceInserts(q, 'master', [])));
  toast(preset ? `${preset.name}: ${preset.about}` : 'Nothing more is done to the finished mix', { label: 'Undo', run: () => { api.undoIfLatest(next); } });
}
export function finishItems(studio: Pick<Studio, 'api' | 'toast'>, p: Project): MenuItem[] {
  const now = finishOf(p);
  return [{ id: NONE, label: 'Nothing added' }, ...MASTER_PRESETS.map((x) => ({ id: x.id, label: x.name }))].map((x, i) => ({ ...x, rule: i === 1, checked: x.id === now, run: () => chooseFinish(studio, x.id) }));
}
