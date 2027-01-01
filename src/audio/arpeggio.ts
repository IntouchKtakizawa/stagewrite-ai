// Turns the notes that are held into a pattern of single ones. The notes of the song stay as they were written.
import type { NoteEvent } from '../music/notes';
import type { Arp } from '../state/schema';

/** `notes` of a section as an arpeggiator plays them. Steps are counted from the start of the section. */
export function arpeggiate(notes: readonly NoteEvent[], arp: Arp, length: number): NoteEvent[] {
  const { rate } = arp, out: NoteEvent[] = [];
  // A note takes part from the step nearest to its start, and in one step at least, so that none is lost.
  const held = notes.map((n, i) => { const from = Math.round(n.start / rate); return { n, i, from, to: Math.max(from + 1, Math.round((n.start + n.dur) / rate)) }; }).sort((a, b) => a.from - b.from || a.i - b.i);
  const last = Math.min(Math.ceil(length / rate), held.reduce((m, h) => Math.max(m, h.to), 0));
  let next = 0, down: typeof held = [], count = 0;
  for (let step = held[0]?.from ?? 0; step < last; step++) {
    down = down.filter((h) => h.to > step);
    // After silence the pattern begins again.
    if (!down.length) count = 0;
    while (next < held.length && held[next].from <= step) down.push(held[next++]);
    if (!down.length) continue;
    const byPitch = (arp.order === 'played' ? [...down] : [...down].sort((a, b) => a.n.pitch - b.n.pitch)).filter((h, i, all) => all.findIndex((o) => o.n.pitch === h.n.pitch) === i);
    const range = Array.from({ length: arp.octaves }, (_, o) => byPitch.map((h) => ({ n: h.n, pitch: h.n.pitch + 12 * o }))).flat().filter((x) => x.pitch <= 127);
    const order = arp.order === 'down' ? range.toReversed() : arp.order === 'updown' && range.length > 2 ? [...range, ...range.slice(1, -1).reverse()] : range;
    if (!order.length) continue;
    // The same song has to sound the same each time, so chance comes from the place.
    const at = arp.order === 'random' ? (Math.imul(step + 1, 2654435761) >>> 8) % order.length : count % order.length, { n, pitch } = order[at], start = step * rate;
    if (start < length) out.push({ ...n, id: `${n.id}~${step}`, pitch, start, dur: Math.max(1, Math.round(Math.min(rate * arp.gate, length - start))) });
    count++;
  }
  return out;
}
