import { useState } from 'react';
import { selectNotes, useStudio } from '../../../app/studio';
import { Switch } from '../../../components/ui';
import type { Track } from '../../../state/schema';
import { FIRST_ARP, setArp, writeArp } from './arp';
import { ArpFields } from './ArpFields';
import { Popover } from './Popover';

/** The arpeggiator of the open track. The written notes stay as they are. */
export function ArpPanel({ anchor, track, onClose }: { anchor: DOMRect; track: Track; onClose: (refocus: boolean) => void }) {
  const { api, toast } = useStudio(), [kept, setKept] = useState(track.arp ?? FIRST_ARP), { arp } = track;
  const write = () => {
    const now = api.current(), next = writeArp(now, track.id);
    if (!next) { toast('That would be too many notes for one section. Choose a longer step first.'); return; }
    const after = api.update(() => next);
    selectNotes([]);
    onClose(true);
    toast(`The pattern is now written into the notes of ${track.name}.`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  return (
    <Popover anchor={anchor} label="Arpeggiator" onClose={onClose} leaves={(to) => !!to.closest('.pr-body, .pf-lane, .pr-bar')}>
      <Switch label="Arpeggiator" desc={`Plays the held notes of ${track.name} one after another`} checked={!!arp} onChange={(on) => { if (arp) setKept(arp); api.update((p) => setArp(p, track.id, on ? kept : null)); }} />
      {arp && <>
        <ArpFields arp={arp} onChange={(patch, key) => api.update((p) => { const now = p.tracks.find((t) => t.id === track.id)?.arp; return now ? setArp(p, track.id, { ...now, ...patch }) : p; }, { key })} />
        <p className="pr-options-note">The notes stay as you wrote them. What you play by hand is heard without it.</p>
        <button type="button" className="btn block" onClick={write}>Write into the notes</button>
      </>}
    </Popover>
  );
}
