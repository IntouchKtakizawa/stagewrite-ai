import type { Arrangement } from '../../audio/arrange';

export function PianoRoll({ arrangement }: { arrangement: Arrangement }) {
  return <div data-stub="PianoRoll">{arrangement.total}</div>;
}
