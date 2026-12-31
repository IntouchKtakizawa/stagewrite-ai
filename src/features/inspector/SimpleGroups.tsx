import { setUi, useStudio } from '../../app/studio';
import { macrosOf } from '../../state/macros';
import { channelName, stripOf } from '../../state/mixer';
import { useSelectedChannel } from '../band/useChannelActions';
import { chooseFinish, finishOf, NONE, OWN } from '../mixer/finish';
import { MASTER_PRESETS } from '../mixer/masterPresets';
import { MacroKnob } from '../mixer/Rack';

/** The knobs of a ready-made sound, in place of the effects they move. */
export function SoundKnobs() {
  const { project: p } = useStudio(), id = useSelectedChannel();
  if (!id) return null;
  const macros = macrosOf(p, id);
  return (
    <div className="insp-knobs">
      {macros.length > 0 ? <ul className="macros" aria-label={`Sound of ${channelName(p, id)}`}>{macros.map((m) => <MacroKnob key={m.id} macro={m} channel={id} />)}</ul>
        : <p className="insp-note">{stripOf(p, id).inserts.length ? <>{channelName(p, id)} has effects of its own. A ready-made sound takes their place.</> : <>Give {channelName(p, id)} a ready-made sound, and a few knobs to shape it appear here.</>}</p>}
      <button type="button" className="btn" onClick={() => setUi({ browser: 'effects' })}>Ready-made sounds</button>
    </div>
  );
}

/** The last step of a song: one choice in place of the mastering tools. */
export function FinishRow() {
  const studio = useStudio(), now = finishOf(studio.project);
  return (
    <select className="select" aria-label="Finish of the song" value={now} onChange={(e) => chooseFinish(studio, e.target.value)}>
      <option value={NONE}>Nothing added</option>
      {now === OWN && <option value={OWN} disabled>Your own mastering</option>}
      {MASTER_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
}
