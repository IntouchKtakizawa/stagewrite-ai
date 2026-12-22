import { GRID_VALUES } from '../../music/timing';
import { setRoll, useRoll, type NewLength } from './store';

export function LengthSelect() {
  const value = useRoll().newLength;
  return (
    <select className="select" aria-label="Length of new notes" title="Length of new notes" value={value} onChange={(e) => setRoll({ newLength: e.target.value as NewLength })}>
      <option value="grid">Length: grid</option>
      {GRID_VALUES.map((g) => <option key={g.value} value={g.value}>Length: {g.label}</option>)}
    </select>
  );
}
