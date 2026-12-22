import type { Arrangement } from '../../audio/arrange';

export function ArrangeView({ arrangement }: { arrangement: Arrangement }) {
  return <div data-stub="ArrangeView">{arrangement.total}</div>;
}
