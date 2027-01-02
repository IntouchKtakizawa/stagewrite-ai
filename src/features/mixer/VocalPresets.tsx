import { useStudio } from '../../app/studio';
import { chainMacros } from '../../audio/fx/chains';
import { IconChevron } from '../../components/Icons';
import { MenuButton } from '../../components/Menu';
import { replaceChain, type MacroRecipe } from '../../state/macros';
import { channelName, stripOf } from '../../state/mixer';
import { VOCAL_PRESETS, vocalPresetOf } from './chains';
import { fromRecipes, type Recipe } from './inserts';
import './mixer.css';

/** A whole-channel preset uses exactly the ordinary insert path, including undo and macros. */
export function useLoadChannelPreset(channel: string) {
  const { api, toast } = useStudio();
  return (title: string, list: readonly (Recipe & { on?: boolean })[], macros?: readonly MacroRecipe[]) => {
    const current = api.current(), name = channelName(current, channel);
    const inserts = fromRecipes(list).map((i, n) => ({ ...i, on: list[n].on !== false }));
    const next = api.update((q) => replaceChain(q, channel, inserts, macros));
    if (next === current) return;
    toast(stripOf(current, channel).inserts.length ? `${title} took the place of the effects on ${name}` : `Loaded ${title} on ${name}`, { label: 'Undo', run: () => { api.undoIfLatest(next); } });
  };
}

/** One-click presets for the selected recording's track, never for the clip or an unrelated channel. */
export function VocalPresetButton({ channel, compact = false }: { channel: string; compact?: boolean }) {
  const { project: p } = useStudio(), load = useLoadChannelPreset(channel);
  if (!p.tracks.some((t) => t.id === channel && t.kind === 'audio') || !VOCAL_PRESETS.length) return null;
  const name = channelName(p, channel), strip = stripOf(p, channel), active = vocalPresetOf(strip.inserts);
  return (
    <MenuButton className={compact ? 'rack-add vocal-preset-btn' : 'btn vocal-preset-btn'} label={`Vocal presets for ${name}`}
      title={`${active ? active.name + '. ' : ''}Choose a preset to replace the effects on ${name}; Undo restores them.`}
      items={VOCAL_PRESETS.map((c) => ({ id: c.id, label: c.name, checked: active?.id === c.id, run: () => load(c.name, c.inserts, chainMacros(c)) }))}>
      <span>{compact ? 'Presets' : active?.name ?? 'Vocal presets'}</span><IconChevron size={12} />
    </MenuButton>
  );
}
