import type { Arrangement } from '../../audio/arrange';

export function ScoreView({ arrangement }: { arrangement: Arrangement }) {
  return <div data-stub="ScoreView">{arrangement.total}</div>;
}
