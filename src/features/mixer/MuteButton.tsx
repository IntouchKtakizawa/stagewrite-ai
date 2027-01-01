import { useSwitch } from './useAutomation';

export function MuteButton({ id, name, muted, onToggle }: { id: string; name: string; muted: boolean; onToggle: () => void }) {
  const { on, held, press } = useSwitch(id, 'mute', muted, onToggle);
  return <button type="button" className="ms mute" aria-pressed={on} aria-disabled={held ? true : undefined} aria-label={`Mute ${name}`} title={held ?? 'Mute'} onClick={press}>M</button>;
}
