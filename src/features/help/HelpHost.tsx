import { useCommands, type Command } from '../../app/commands';
import { HelpPanel } from '../../app/parts';
import { openHelp, openTopic, useHelp } from './help';
import { TOPICS } from './topics';

const COMMANDS: Command[] = [
  { id: 'help.steps', label: 'Step by step…', menu: 'Help', words: 'how to tutorial manual guide instructions beginner start learn', run: () => openHelp(openTopic() ?? 'all') },
  ...TOPICS.map((t): Command => ({ id: `help.${t.id}`, label: `How to: ${t.label}`, menu: 'Help', hidden: true, words: `help tutorial ${t.words}`, run: () => openHelp(t.id) })),
];

/** The help that stays beside the work, and the commands that open it. The panel is only fetched when it is asked for. */
export function HelpHost() {
  useCommands(COMMANDS, 'app');
  return useHelp().topic ? <HelpPanel /> : null;
}
