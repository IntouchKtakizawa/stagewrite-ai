// Recorded instruments on this device: what is here, how large each one is, and saving or removing it.
// Nothing is fetched until somebody presses a button.
import { LIBRARY } from '../../audio/library/catalogue';
import { FAMILY_NAMES } from '../../audio/library/facts';
import { canKeep, dropPack, savePack, stopPack, usePacks, type Pack } from '../../audio/library/packs';
import type { LibraryInfo } from '../../audio/library/types';
import { useStudio } from '../../app/studio';
import { useKeptFocus } from '../../components/useKeptFocus';
import { sizeLabel } from '../io/importAudioFiles';
import '../io/io.css';
import './instruments.css';

const problemOf = (p: Pack) => (p.problem === 'full' ? 'This browser has no room left for it. Remove another instrument, or free some space under Storage.'
  : p.files ? 'Not all of it could be fetched. Check your connection, then save the rest.' : 'Nothing of it could be fetched. Check your connection, then try again.');
const said = (p: Pack, all: number) => (p.state === 'here' ? 'On this device' : p.state === 'busy' ? `Saving ${sizeLabel(p.bytes ?? 0)} of ${sizeLabel(all)}` : p.state === 'part' ? `Partly on this device, ${p.files} of ${p.of} files` : 'Not on this device');

/** One instrument, and the button that saves or removes it. */
export function PackState({ info }: { info: LibraryInfo }) {
  const packs = usePacks(), { toast } = useStudio(), p = packs?.[info.id], all = info.bytes[2], keep = useKeptFocus<HTMLDivElement>();
  if (!canKeep()) return <p className="pack-said">{sizeLabel(all)}. This browser cannot keep sounds for offline use.</p>;
  if (!p) return <p className="pack-said">{sizeLabel(all)}</p>;
  const save = async () => { if (await savePack(info.id)) toast(`${info.name} is on this device and plays without a connection`); };
  const remove = async () => {
    try { await dropPack(info.id); toast(`${info.name} is removed from this device. A song that uses it fetches what it plays again.`); } catch { toast(`${info.name} could not be removed. Try again.`); }
  };
  return (
    <div className="pack" {...keep}>
      <p className="pack-said" id={`pack-${info.id}`}>{p.state === 'busy' ? said(p, all) : `${sizeLabel(all)}. ${said(p, all)}`}</p>
      {p.state === 'busy' && <progress className="io-progress" max={all} value={p.bytes ?? 0} aria-label={`Saving ${info.name}`} />}
      <div className="pack-acts">
        {p.state === 'busy' ? <button type="button" className="btn" aria-label={`Stop saving ${info.name}`} onClick={() => stopPack(info.id)}>Stop</button> : <>
          {p.state !== 'here' && <button type="button" className="btn" aria-label={`${p.state === 'part' ? 'Save the rest of' : 'Save'} ${info.name} for offline`} aria-describedby={`pack-${info.id}`} onClick={() => { void save(); }}>{p.state === 'part' ? 'Save the rest' : 'Save for offline'}</button>}
          {p.state !== 'none' && <button type="button" className="btn ghost" aria-label={`Remove ${info.name} from this device`} onClick={() => { void remove(); }}>Remove</button>}
        </>}
      </div>
      {p.problem && p.state !== 'busy' && <p className="field-error" role="alert">{problemOf(p)}</p>}
    </div>
  );
}

/** All instruments of the library, by family. */
export function PackManager() {
  const packs = usePacks(), here = LIBRARY.filter((i) => packs?.[i.id]?.state === 'here'), bytes = (list: readonly LibraryInfo[]) => sizeLabel(list.reduce((sum, i) => sum + i.bytes[2], 0));
  const families = [...new Set(LIBRARY.map((i) => i.family))];
  return (
    <details className="set-licences packs">
      <summary>{LIBRARY.length === 1 ? '1 recorded instrument' : `${LIBRARY.length} recorded instruments`}, {bytes(LIBRARY)}</summary>
      <p className="set-note">{here.length ? `${here.length === LIBRARY.length ? 'All of them are' : `${here.length} of them ${here.length === 1 ? 'is' : 'are'}`} on this device, ${bytes(here)}. ` : ''}A song fetches only the recordings it plays. Save an instrument to have all of it without a connection.</p>
      {families.map((f) => (
        <section key={f} aria-label={FAMILY_NAMES[f]}>
          <h4>{FAMILY_NAMES[f]}</h4>
          <ul>{LIBRARY.filter((i) => i.family === f).map((i) => <li key={i.id}><strong>{i.name}</strong><PackState info={i} /></li>)}</ul>
        </section>
      ))}
    </details>
  );
}
