import { instrumentGroups } from '../../audio/presets';

export const InstrumentOptions = () => <>{instrumentGroups().map((g) => <optgroup key={g.category} label={g.category}>{g.items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</optgroup>)}</>;
