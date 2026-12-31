import { setUi, useStudio } from '../../app/studio';
import { macrosOf } from '../../state/macros';
import { channelName, replaceInserts, setMasterStyle, stripOf } from '../../state/mixer';
import { useSelectedChannel } from '../band/useChannelActions';
import { fromRecipes } from '../mixer/inserts';
import { MASTER_PRESETS, masterChain } from '../mixer/masterPresets';
import { MacroKnob } from '../mixer/Rack';

/** The knobs of a ready-made sound, in place of the effects they move. */
export function SoundKnobs() {
  const { project: p } = useStudio(), id = useSelectedChannel();
  if (!id) return null;
  const macros = macrosOf(p, id);
  return (
    <div className="insp-knobs">
      {macros.length > 0 ? <ul className="macros" aria-label={`Sound of ${channelName(p, id)}`}>{macros.map((m) => <MacroKnob key={m.id} macro={m} channel={id} />)}</ul>
        : <p className="insp-note">Give {channelName(p, id)} a ready-made sound, and a few knobs to shape it appear here.</p>}
      <button type="button" className="btn" onClick={() => setUi({ browser: 'effects' })}>Ready-made sounds</button>
    </div>
  );
}

const OWN = 'own', NONE = 'none';
/** The last step of a song: one choice in place of the mastering tools. */
export function FinishRow() {
  const { api, project: p, toast } = useStudio(), chain = stripOf(p, 'master').inserts;
  const shape = (list: readonly { type: string }[]) => list.map((i) => i.type).join();
  const now = !chain.length ? NONE : MASTER_PRESETS.find((x) => shape(masterChain(x)) === shape(chain) && masterChain(x).every((r, i) => Object.entries(r.params ?? {}).every(([k, v]) => chain[i].params[k] === v)))?.id ?? OWN;
  const choose = (id: string) => {
    const preset = MASTER_PRESETS.find((x) => x.id === id);
    const next = api.update((q) => (preset ? setMasterStyle(replaceInserts(q, 'master', fromRecipes(masterChain(preset))), 'clean') : replaceInserts(q, 'master', [])));
    toast(preset ? `${preset.name}: ${preset.about}` : 'Nothing more is done to the finished mix', { label: 'Undo', run: () => { api.undoIfLatest(next); } });
  };
  return (
    <select className="select" aria-label="Finish of the song" value={now} onChange={(e) => choose(e.target.value)}>
      <option value={NONE}>Nothing added</option>
      {now === OWN && <option value={OWN} disabled>Your own mastering</option>}
      {MASTER_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
}
