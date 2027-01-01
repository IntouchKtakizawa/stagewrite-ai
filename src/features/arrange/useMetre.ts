import { useStudio } from '../../app/studio';
import { prettySymbol } from '../../components/ui';
import { MODES, noteName, prefersFlats } from '../../music/theory';
import { chosenTs, sameTs, TIME_SIGNATURES, tsFullLabel, tsLabel, type TimeSignature } from '../../music/timing';
import { sameKey } from '../../state/keys';
import { holdsNotes, sectionKey, sectionSig, setSectionTimeSignature, setTimeSignature, type Project, type Section, type SongKey } from '../../state/project';

/** The metres to choose from. One that came in with a file is among them. */
export const metreChoices = (now: TimeSignature): TimeSignature[] => (TIME_SIGNATURES.some((x) => tsLabel(x) === tsLabel(now)) ? TIME_SIGNATURES : [now, ...TIME_SIGNATURES]);

/** What a new metre does to the music that is there. */
export const metreRule = (sections: readonly Section[]) => (sections.some(holdsNotes) ? 'A new metre moves the bar lines. Notes and their chords keep their time.' : 'In a new metre every chord stays in its bar.');

/** Change a metre, and say so when recordings moved along, because that can be off screen. */
export function useMetre() {
  const { api, toast } = useStudio();
  const run = (change: (p: Project) => Project) => {
    const was = api.current(), done = api.update(change), before = new Map(was.clips.map((c) => [c.id, c.start]));
    if (done === was || !done.clips.some((c) => before.has(c.id) && before.get(c.id) !== c.start)) return;
    toast('Recordings after the change moved with the music', { label: 'Undo', run: () => { if (!api.undoIfLatest(done)) toast('The song has changed since then. Use Undo to step back.'); } });
  };
  return {
    setSong: (ts: TimeSignature) => run((now) => setTimeSignature(now, chosenTs(ts))),
    setSection: (id: string, ts: TimeSignature | null) => run((now) => setSectionTimeSignature(now, now.sections.findIndex((s) => s.id === id), ts && chosenTs(ts))),
  };
}

/** "E♭ Minor", by its own usual name unless Settings asks for one spelling throughout. */
export const keyText = (key: SongKey, forced?: boolean) => `${prettySymbol(noteName(key.tonic, forced ?? prefersFlats(key.tonic, key.mode)))} ${MODES[key.mode].label}`;

/** "7/8 (2+3+2), E♭ Minor": what sets this section apart from the song. Empty when nothing does. */
export function ownText(p: Project, index: number, forced?: boolean): string {
  const s = p.sections[index], ts = sectionSig(p, s), key = sectionKey(p, s);
  return [s?.timeSig && !sameTs(ts, p.timeSig) ? tsFullLabel(ts) : '', s?.key && !sameKey(key, p) ? keyText(key, forced) : ''].filter(Boolean).join(', ');
}
