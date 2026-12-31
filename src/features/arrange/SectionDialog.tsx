import { Dialog } from '../../components/ui';
import { NumberField } from '../../components/NumberField';
import { useStudio } from '../../app/studio';
import { barTicks } from '../../music/timing';
import { LIMITS, sectionSig, sectionTicks, setSectionBars, setSectionRepeat } from '../../state/project';

const bars = (n: number) => { const v = Math.round(n * 100) / 100; return `${v} bar${v === 1 ? '' : 's'}`; };

/** Exact repeats and length for one section. */
export function SectionDialog({ index, onClose }: { index: number | null; onClose: () => void }) {
  const { api, project: p } = useStudio();
  const s = index === null ? undefined : p.sections[index];
  const pass = s ? sectionTicks(s, p.timeSig) / barTicks(sectionSig(p, s)) : 0;
  return (
    <Dialog open={!!s} onClose={onClose} title={s ? s.name : 'Section'}>
      {s && index !== null && (
        <div className="dialog-body arr-length">
          <div className="prop"><span className="label">Repeats</span><NumberField label="Repeats" value={s.repeat} min={1} max={LIMITS.repeat} onChange={(v, key) => api.update((prev) => setSectionRepeat(prev, index, v), { key })} /></div>
          <div className="prop"><span className="label">Shortest length</span><NumberField label="Shortest length in bars" value={s.bars} min={1} max={LIMITS.bars} onChange={(v, key) => api.update((prev) => setSectionBars(prev, index, v), { key })} /></div>
          <p className="muted">{pass > s.bars ? `The chords and notes need ${bars(pass)}, so the section is longer than its shortest length.` : 'The section grows past this when its chords or notes need more room.'}</p>
          <p>Lasts {bars(pass)}{s.repeat > 1 ? `, played ${s.repeat} times: ${bars(pass * s.repeat)} in all` : ''}.</p>
        </div>
      )}
      <div className="dialog-foot"><button type="button" className="btn primary" onClick={onClose}>Done</button></div>
    </Dialog>
  );
}
