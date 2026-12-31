import { IconChevron } from '../components/Icons';
import { MenuButton } from '../components/Menu';
import { Seg, useMediaQuery } from '../components/ui';
import { LEVELS, levelName } from './levels';
import { setUi, useLevel } from './studio';

/** How much of the studio is shown. A row of three where there is room, a menu where there is not. */
export function LevelSwitch() {
  const level = useLevel(), narrow = useMediaQuery('(max-width: 1359px)');
  if (!narrow) return <span className="level-switch" title={LEVELS.find((l) => l.id === level)!.about}><Seg label="How much is shown" value={level} options={LEVELS.map((l) => ({ value: l.id, label: l.label }))} onChange={(to) => setUi({ level: to })} /></span>;
  return (
    <MenuButton className="btn ghost level-switch" label={`How much is shown: ${levelName(level)}`} title={LEVELS.find((l) => l.id === level)!.about}
      items={LEVELS.map((l) => ({ id: l.id, label: l.label, checked: l.id === level, run: () => setUi({ level: l.id }) }))}>{levelName(level)}<IconChevron size={12} /></MenuButton>
  );
}
