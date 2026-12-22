import type { Arrangement } from '../audio/arrange';
import { Dialog, Sheet } from '../components/ui';
import type { DiagramKind } from '../features/chords/ChordEditor';
import { ExportDialog } from '../features/io/ExportDialog';
import { ImportDialog } from '../features/io/ImportDialog';
import { HistoryDialog } from '../features/projects/HistoryDialog';
import { TemplateDialog } from '../features/projects/TemplateDialog';
import { SettingsPanel } from '../features/settings/SettingsPanel';
import { CommandPalette } from './CommandPalette';
import { ShortcutList } from './ShortcutList';
import type { DialogId, Spelling, ThemePref } from './studio';

export interface Prefs {
  theme: ThemePref; setTheme: (t: ThemePref) => void;
  spelling: Spelling; setSpelling: (s: Spelling) => void;
  diagram: DiagramKind; setDiagram: (d: DiagramKind) => void;
}

export function Dialogs({ open, onClose, prefs, arrangement }: { open: DialogId; onClose: () => void; prefs: Prefs; arrangement: Arrangement }) {
  return (
    <>
      <Sheet open={open === 'settings'} onClose={onClose} label="Settings"><SettingsPanel prefs={prefs} onClose={onClose} /></Sheet>
      <Dialog open={open === 'export'} onClose={onClose} title="Export"><ExportDialog arrangement={arrangement} onClose={onClose} /></Dialog>
      <Dialog open={open === 'import'} onClose={onClose} title="Import"><ImportDialog onClose={onClose} /></Dialog>
      <Dialog open={open === 'new'} onClose={onClose} title="New song" size="wide"><TemplateDialog onClose={onClose} /></Dialog>
      <Dialog open={open === 'history'} onClose={onClose} title="Version history"><HistoryDialog onClose={onClose} /></Dialog>
      <Dialog open={open === 'shortcuts'} onClose={onClose} title="Keyboard shortcuts" size="wide"><ShortcutList /></Dialog>
      <Dialog open={open === 'palette'} onClose={onClose} title="Find a command" bare><CommandPalette onClose={onClose} /></Dialog>
    </>
  );
}
