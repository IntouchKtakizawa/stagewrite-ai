import { useState, type ReactNode } from 'react';
import { keyNow, withKey } from '../../app/commands';
import { useStudio } from '../../app/studio';
import { IconArrowLeft, IconMore, IconPencil, IconTrash } from '../../components/Icons';
import { MenuButton } from '../../components/Menu';
import { Dialog, Seg, useMediaQuery } from '../../components/ui';
import type { NoteBase } from '../../music/measures';
import { LETTERS, type Letter } from '../../music/spelling';
import type { Accidental, EntryValue } from './edits';
import { setPrefs, usePrefs } from './prefs';

interface Props {
  input: boolean;
  /** Length to mark as current, or null when the selection has several. */
  shown: EntryValue | null;
  /** Picking a length while writing triplets keeps writing triplets. */
  keepTriplet: boolean;
  accidental: Accidental | null;
  /** Whether any note is selected. */
  some: boolean;
  chordStaff: boolean;
  actions: {
    toggleInput: () => void;
    setLength: (v: EntryValue) => void;
    dot: () => void;
    triplet: () => void;
    alter: (a: Accidental) => void;
    tie: () => void;
    writeRest: () => void;
    remove: () => void;
    letter: (l: Letter) => void;
    move: (steps: 1 | -1) => void;
    sideways: (dir: 1 | -1) => void;
    print: () => void;
  };
}

const VALUES: [NoteBase, string, string][] = [
  [1, 'Whole note', '\uE1D2'], [2, 'Half note', '\uE1D3'], [4, 'Quarter note', '\uE1D5'], [8, 'Eighth note', '\uE1D7'], [16, 'Sixteenth note', '\uE1D9'], [32, 'Thirty-second note', '\uE1DB'],
];
const ACCIDENTALS: [Accidental, string, string, string][] = [[-1, 'Flat', '\uE260', '-'], [0, 'Natural', '\uE261', '='], [1, 'Sharp', '\uE262', '+']];

/** The command behind each button, by the key it comes with. */
const COMMAND_OF: Readonly<Record<string, string>> = { 1: 'value.1', 2: 'value.2', 3: 'value.4', 4: 'value.8', 5: 'value.16', 6: 'value.32', '.': 'dot', 'Shift+T': 'triplet', '-': 'flat', '=': 'natural', '+': 'sharp', T: 'tie', 0: 'rest', Backspace: 'delete' };

/** Keeps keyboard focus in the score, so typing notes goes on after a click up here. */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

export function ScoreToolbar({ input, shown, keepTriplet, accidental, some, chordStaff, actions }: Props) {
  const { toast, track } = useStudio();
  const prefs = usePrefs();
  const phone = useMediaQuery('(max-width: 767px)');
  const [asking, setAsking] = useState(false);

  const tool = (label: string, key: string | null, body: ReactNode, run: () => void, { pressed, blocked }: { pressed?: boolean; blocked?: string } = {}) => (
    <button key={label} type="button" className="icon-btn score-tool" aria-label={label} title={blocked ? `${label}. ${blocked}` : key ? withKey(label, `score.${COMMAND_OF[key]}`, key) : label}
      aria-pressed={pressed} aria-disabled={blocked ? true : undefined} onPointerDown={keepFocus} onClick={() => { if (blocked) toast(blocked); else run(); }}>{body}</button>
  );
  const glyph = (char: string, cls = '') => <span className={`score-glyph ${cls}`} aria-hidden>{char}</span>;
  const pick = 'Select a note first.';

  const write = (
    <button type="button" className="btn score-write" aria-pressed={input} title={withKey('Write notes', 'score.input', 'N')} onPointerDown={keepFocus} onClick={actions.toggleInput}>
      <IconPencil size={16} />{input ? 'Stop writing' : 'Write notes'}
    </button>
  );
  const values = VALUES.map(([base, label, char], i) => tool(label, String(i + 1), glyph(char, 'note'), () => actions.setLength({ base, dot: false, triplet: keepTriplet }), { pressed: shown?.base === base }));
  const marks = [
    tool('Dotted', '.', glyph('\uE1E7', 'dot'), actions.dot, { pressed: !!shown?.dot }),
    tool('Triplet', 'Shift+T', <span className="score-three" aria-hidden>3</span>, actions.triplet, { pressed: !!shown?.triplet }),
  ];
  const accidentals = ACCIDENTALS.map(([acc, label, char, key]) => tool(label, key, glyph(char), () => actions.alter(acc), { pressed: input ? accidental === acc : undefined, blocked: input || some ? undefined : pick }));
  const edits = [
    tool('Tie or extend', 'T', <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden><path d="M2 3c4 7 12 7 16 0-4 5-12 5-16 0z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" /></svg>, actions.tie, { blocked: some ? undefined : pick }),
    tool(input ? 'Write a rest' : 'Turn into rests', '0', glyph('\uE4E5', 'rest'), actions.writeRest, { blocked: input || some ? undefined : pick }),
    tool('Delete', 'Backspace', <IconTrash size={16} />, actions.remove, { blocked: input || some ? undefined : pick }),
  ];

  const options = (
    <MenuButton label="Score options" items={[
      { id: 'chords', label: 'Chord staff', checked: chordStaff, run: () => setPrefs({ chords: chordStaff ? 'off' : 'on' }) },
      { id: 'tempo', label: 'Tempo mark', checked: prefs.tempo, run: () => setPrefs({ tempo: !prefs.tempo }) },
      { id: 'small', label: 'Small staves', rule: true, checked: prefs.size === 'small', run: () => setPrefs({ size: 'small' }) },
      { id: 'normal', label: 'Normal staves', checked: prefs.size === 'normal', run: () => setPrefs({ size: 'normal' }) },
      { id: 'large', label: 'Large staves', checked: prefs.size === 'large', run: () => setPrefs({ size: 'large' }) },
      { id: 'header', label: 'Print title', rule: true, checked: prefs.header, run: () => setPrefs({ header: !prefs.header }) },
      { id: 'composer', label: 'Composer…', run: () => setAsking(true) },
      { id: 'print', label: 'Print score…', hint: keyNow('file.print', 'Mod+P'), run: actions.print },
    ]}><IconMore size={18} /></MenuButton>
  );
  const which = <Seg label="Staves" value={prefs.all ? 'all' : 'one'} options={[{ value: 'all', label: 'All tracks' }, { value: 'one', label: track && !phone ? track.name : 'One track' }]} onChange={(v) => setPrefs({ all: v === 'all' })} />;
  const composer = (
    <Dialog open={asking} onClose={() => setAsking(false)} title="Composer">
      <form className="score-composer" onSubmit={(e) => { e.preventDefault(); setAsking(false); }}>
        <label className="field"><span className="label">Printed under the title</span>
          <input className="input" type="text" maxLength={80} value={prefs.composer} onChange={(e) => setPrefs({ composer: e.target.value })} /></label>
        <button type="submit" className="btn primary">Done</button>
      </form>
    </Dialog>
  );

  if (phone) {
    return (
      <>
        <div className="score-bar">{write}<span className="score-gap" />{which}{options}</div>
        {(input || some) && (
          <div className="score-pad" role="toolbar" aria-label="Notation">
            {input && <div className="score-row">{LETTERS.map((l) => <button key={l} type="button" className="btn score-letter" aria-label={`Write ${l}`} onPointerDown={keepFocus} onClick={() => actions.letter(l)}>{l}</button>)}</div>}
            <div className="score-row">{values}{marks[0]}</div>
            <div className="score-row">{accidentals}{marks[1]}{edits}</div>
            <div className="score-row">
              {tool('Previous note', null, <IconArrowLeft size={18} />, () => actions.sideways(-1))}
              {tool('Next note', null, <IconArrowLeft size={18} className="score-right" />, () => actions.sideways(1))}
              {tool('Up a step', null, <IconArrowLeft size={18} className="score-up" />, () => actions.move(1), { blocked: some ? undefined : pick })}
              {tool('Down a step', null, <IconArrowLeft size={18} className="score-down" />, () => actions.move(-1), { blocked: some ? undefined : pick })}
            </div>
          </div>
        )}
        {composer}
      </>
    );
  }
  return (
    <div className="score-bar" role="toolbar" aria-label="Notation">
      {write}<span className="score-rule" />{values}{marks}<span className="score-rule" />{accidentals}<span className="score-rule" />{edits}
      <span className="score-gap" />{which}{options}{composer}
    </div>
  );
}
