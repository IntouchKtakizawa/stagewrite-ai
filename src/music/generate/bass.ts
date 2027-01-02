// The bass. It belongs to the kick and to the chords at once: where it speaks comes from the drums as they
// are in the song, and what it says is the root, with a fifth, an octave or a step into the next chord between.
import { chordAt, chordScale, pcOf, pitchesIn, tonesOf, type ChordShape } from '../compose/scale';
import type { NoteDraft } from '../compose/line';
import { clamp, isPeak, rand, S, touch, type Ctx, type Place } from './place';
import type { BassGrammar } from './styles';

interface Hit { at: number; len: number; vel: number; pitch: number; /** Runs into the next note, which a gliding bass hears as a slide. */ tied?: boolean }

/** How low a bass goes is how heavy it is: a light one keeps out of the lowest notes. */
const floorOf = (weight: number) => (weight > 0.6 ? 28 : weight > 0.3 ? 30 : 33);
const rootOf = (c: ChordShape, low: number) => low + pcOf((c.bass ?? c.root) - low);

const LINES: Partial<Record<BassGrammar, readonly string[]>> = {
  // 1 the root, 8 its octave, 5 the fifth, 7 the seventh of the scale, = holds on, . silence. Capitals do not exist here, so energy is in the choice.
  offbeat: ['..1=..1=..1=..1=', '..1=..1=..1=.81=', '..11..1=..11..8=', '.1.1..1=.1.1..8.'],
  rolling: ['.111.111.111.111', '.1.1.1.1.1.1.118', '.11..11..11..118', '..11..11..11..1.'],
  pulse: ['1=1=1=1=1=1=1=1=', '1=1=1=1=1=1=1=8=', '1=8=1=8=1=8=1=8=', '1=1=8=1=1=1=8=1='],
  bounce: ['1=.18=.11=.18=..', '1==1==8=1==1==8=', '1=8=1=8=1=8=1=8=', '1=.1.18=1=.1.18='],
  driven: ['1==1==1=1==1==8=', '1=1=1=1=1=1=1=1=', '1==1==1==1==1=1=', '.111.111.111.118'],
  odd: ['1====5==1=8==...', '1==1==1====8==5=', '1=...1==8=...1==', '.1==.1==.5==.8=='],
};

/** Notes on the grid of a line, each as long as it is written. */
function written(line: string, chord: (at: number) => ChordShape, steps: number, low: number, place: Place): Hit[] {
  const out: Hit[] = [];
  for (let at = 0; at < steps; at++) {
    const c = line[at % line.length];
    if (c === '.' || c === '=') continue;
    let len = 1;
    while (line[(at + len) % line.length] === '=' && at + len < steps) len++;
    const ch = chord(at), root = rootOf(ch, low), fifth = tonesOf(ch, place.key).has(pcOf(ch.root + 7)) ? 7 : 12;
    out.push({ at, len, vel: at % 4 === 0 ? 104 : 94, pitch: root + (c === '8' ? 12 : c === '5' ? fifth : 0) });
  }
  return out;
}

export function writeBassPart(ctx: Ctx, place: Place, seed: number, kicks: readonly number[]): NoteDraft[] {
  const { set, style } = ctx, steps = Math.floor(place.ticks / S), bar = place.bar / S, weight = set.bassWeight, low = floorOf(weight), again = Math.min(2, place.nth);
  const chord = (at: number) => chordAt(place.spans, at * S)!, edges = place.spans.map((s) => Math.round(s.start / S)), changes = new Set(edges);
  const nextEdge = (at: number) => edges.find((e) => e > at) ?? steps;
  const grammar = style.bass;
  let hits: Hit[] = [];
  const calm = place.kind === 'intro' || place.kind === 'breakdown' || place.kind === 'bridge' || (place.kind === 'outro' && !style.plays.drop);
  if (calm) {
    hits = edges.map((at) => ({ at, len: nextEdge(at) - at, vel: 90, pitch: rootOf(chord(at), low) }));
  } else if (grammar === 'boom' || grammar === 'slide') {
    // The 808 is the tail of the kick. Without the kick it has nothing to hold on to, so it starts with it.
    const on = [...new Set([...kicks.filter((k) => k < steps), ...(kicks.length ? [] : edges)])].filter((k, i, all) => {
      const close = i > 0 && k - all[i - 1] < 2;
      return !close && (k % bar === 0 || changes.has(k) || rand(seed, 'skip', k % (bar * 4), again)() < 0.55 + weight * 0.5);
    });
    const r = (what: string, k: number) => rand(seed, what, k % (bar * 4), again)(), bold = (grammar === 'slide' ? 0.35 : 0.1) + set.complexity * 0.4;
    on.forEach((k, i) => {
      const next = on[i + 1] ?? steps, ch = chord(k), root = rootOf(ch, low), until = Math.min(next, k + (weight > 0.35 ? 16 : 6));
      const scale = chordScale(ch, place.key), strong = k % bar === 0 || changes.has(k);
      let pitch = root;
      if (!strong && r('other', k) < bold * 0.7) {
        const fifth = tonesOf(ch, place.key).has(pcOf(ch.root + 7)) ? root + 7 : root + 12;
        pitch = r('which', k) < 0.45 ? root + 12 : fifth - (fifth - 12 >= low ? 12 : 0);
      }
      const len = Math.min(until, nextEdge(k)) - k;
      hits.push({ at: k, len, vel: strong ? 112 : 102, pitch });
      // The slide: the note moves on while it sounds, and comes back with the next kick.
      if (len >= 5 && r('slide', k) < bold && k % (bar * 2) >= bar / 2) {
        const last = hits[hits.length - 1], wish = grammar === 'slide' && len >= 8 && r('long', k) < 0.5 ? 4 : 2;
        // Swing delays every second sixteenth, which would open a gap before a slide that lands there.
        const tail = set.swing && (k + len - wish) % 2 ? wish + 1 : wish;
        const goal = r('goal', k) < 0.55 ? pitch + 12 : pitchesIn(scale, pitch + 2, pitch + 7).at(r('far', k) < 0.5 ? -1 : 0) ?? pitch + 12;
        last.len -= tail; last.tied = true;
        hits.push({ at: k + len - tail, len: tail, vel: 96, pitch: goal > low + 24 ? goal - 12 : goal });
      }
    });
  } else if (grammar === 'live') {
    // A player: the root with the kick, a word of its own before the next chord.
    const r = (what: string, k: number) => rand(seed, what, k % (bar * 4), again)();
    const on = [...new Set([...edges, ...kicks.filter((k) => k < steps)])].sort((a, b) => a - b).filter((k, i, all) => changes.has(k) || !(i > 0 && k - all[i - 1] < 2 && changes.has(all[i - 1])) || r('two', k) < set.complexity);
    const extra = new Set(on);
    for (let b = 0; b * bar < steps; b++) for (const at of [6, 11, 14, 10]) if (b * bar + at < steps && ![-1, 0, 1].some((d) => extra.has(b * bar + at + d)) && r('word', b * bar + at) < set.complexity * (0.2 + place.level * 0.3)) extra.add(b * bar + at);
    const all = [...extra].sort((a, b) => a - b);
    all.forEach((k, i) => {
      const next = all[i + 1] ?? steps, ch = chord(k), root = rootOf(ch, low), scale = chordScale(ch, place.key), leads = changes.has(next) && !changes.has(k);
      let pitch = root;
      if (leads && next < steps && next - k <= 3) {
        // From a step below or above into the next root.
        const goal = rootOf(chord(next), low), near = pitchesIn(scale, goal - 2, goal + 2).filter((p) => p !== goal && p >= low - 1);
        pitch = near.length ? near[Math.floor(r('near', k) * near.length)] : root;
      } else if (!changes.has(k) && k % bar !== 0) {
        const tones = pitchesIn(tonesOf(ch, place.key), low, low + 17).filter((p) => Math.abs(p - root) <= 12 && ([0, 7].includes(pcOf(p - root)) || (next - k <= 3 && [3, 4, 9].includes(pcOf(p - root)))));
        if (r('tone', k) < 0.3 + set.complexity * 0.4) pitch = tones[Math.floor(r('which', k) * tones.length)] ?? root;
      }
      const share = weight > 0.5 ? 1 : 0.55 + weight * 0.6;
      hits.push({ at: k, len: Math.max(1, Math.min(next, nextEdge(k)) - k) * share, vel: changes.has(k) ? 104 : 90, pitch });
    });
  } else {
    const lines = LINES[grammar]!, index = (what: string) => Math.floor(rand(seed, what)() * lines.length), main = lines[index('line')], turn = lines[index(`turn${again}`)];
    // A verse of a style with a strong hook holds its notes, so that the hook has somewhere to go.
    const plain = !isPeak(place.kind) && (grammar === 'driven' || (grammar === 'bounce' && place.level < 0.45));
    hits = plain ? edges.flatMap((at) => { const len = nextEdge(at) - at, out: Hit[] = []; for (let k = 0; k < len; k += 8) out.push({ at: at + k, len: Math.min(8, len - k), vel: 92, pitch: rootOf(chord(at), low) }); return out; })
      : written(main, chord, steps, low, place).filter((h) => Math.floor(h.at / bar) % 4 !== 3 || set.complexity < 0.25);
    if (!plain && set.complexity >= 0.25) hits = [...hits, ...written(turn, chord, steps, low, place).filter((h) => Math.floor(h.at / bar) % 4 === 3)].sort((a, b) => a.at - b.at);
    // A little of the scale on the way into a new chord.
    hits = hits.map((h, i) => {
      const next = hits[i + 1];
      if (!next || !changes.has(next.at) || changes.has(h.at) || next.at - h.at > 2 || rand(seed, 'walk', h.at % (bar * 8))() > set.complexity * 0.8) return h;
      const near = pitchesIn(chordScale(chord(h.at), place.key), next.pitch - 2, next.pitch + 2).filter((p) => p !== next.pitch && p >= low - 1);
      return near.length ? { ...h, pitch: near[0] } : h;
    });
    if (weight < 0.35) hits = hits.map((h) => ({ ...h, len: h.len * 0.6 }));
  }
  // The last beat before a strong passage is left empty, as the drums do.
  const stop = isPeak(place.next) && !calm ? steps - 4 : steps;
  hits = hits.filter((h) => h.at < stop).sort((a, b) => a.at - b.at);
  // One note at a time. Notes that do not slide end a moment early, so that the next one starts anew.
  const gap = Math.ceil((set.bpm * 480 * 0.07) / 60);
  return hits.flatMap((h, i) => {
    const end = Math.min(h.at + h.len, hits[i + 1]?.at ?? stop, stop) * S, start = h.at * S, touches = hits[i + 1] && end >= hits[i + 1].at * S;
    const dur = Math.round(end - start - (touches && !h.tied ? Math.min(gap, (end - start) * 0.4) : 0));
    return dur < 20 ? [] : [{ start, dur, pitch: clamp(h.pitch, 24, 60), vel: touch(ctx, place, h.vel) }];
  });
}
