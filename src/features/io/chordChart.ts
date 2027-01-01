// The song's chords as plain text, bar by bar, in the metre of each section.
import { chordSymbol, MODES, noteName, romanNumeral, type Chord } from '../../music/theory';
import { barTicks, PPQ, pulseTicks, sameTs, tsFullLabel, type TimeSignature } from '../../music/timing';
import { namesIn, sameKey } from '../../state/keys';
import { partsOf } from '../lyrics/lyrics';
import { sectionKey, sectionSig, sectionTicks, type Project } from '../../state/schema';

const BARS_PER_LINE = 4;

/**
 * One entry per bar. A single chord fills its bar; when there are more, each stands on its beat and
 * "/" marks the beats between. "%" repeats the bar before, "N.C." has no chord. A change that falls
 * between beats is written with its length in beats instead.
 */
export function chartBars(chords: readonly Pick<Chord, 'root' | 'quality' | 'bass' | 'beats'>[], length: number, ts: TimeSignature, flats: boolean, key?: Pick<Project, 'tonic' | 'mode'>): string[] {
  const bar = barTicks(ts), pulse = pulseTicks(ts);
  let at = 0;
  const spans = chords.map((c) => { const start = at; at += c.beats * PPQ; return { start, end: at, symbol: chordSymbol(c, flats, key) }; });
  const bars: string[] = [];
  for (let from = 0; from < length; from += bar) {
    const to = from + bar;
    const inside = spans.filter((s) => s.start < to && s.end > from);
    if (!inside.length) { bars.push('N.C.'); continue; }
    const starting = inside.filter((s) => s.start >= from);
    if (!starting.length) { bars.push(inside[0].end >= to || inside.length === 1 ? '%' : inside[0].symbol); continue; }
    if (starting.length === 1 && starting[0].start === from) { bars.push(starting[0].symbol); continue; }
    if (starting.every((s) => (s.start - from) % pulse === 0)) {
      const beats: string[] = [];
      for (let t = from; t < to; t += pulse) {
        const s = inside.find((x) => (t === from ? x.start <= t && x.end > t : x.start === t));
        beats.push(s ? s.symbol : inside.some((x) => x.start < t && x.end > t) ? '/' : '-');
      }
      bars.push(beats.join(' '));
    } else {
      bars.push(inside.map((s) => `${s.symbol}(${+((Math.min(s.end, to) - Math.max(s.start, from)) / pulse).toFixed(2)})`).join(' '));
    }
  }
  return bars;
}

/** The key, tempo and metre of a song in a line. */
export const songLine = (p: Project, flats: boolean) => `${noteName(p.tonic, flats)} ${MODES[p.mode].label} · ${p.bpm} BPM · ${tsFullLabel(p.timeSig)}`;

/** The chords with the words of each section under them. With `key`, chords from outside the key are named as musicians write them. */
export function chordChart(p: Project, flats: boolean, key?: Pick<Project, 'tonic' | 'mode'>): string {
  const lines = [p.name, songLine(p, flats), ''];
  let last = p.timeSig, lastKey = sectionKey(p, undefined);
  for (const { heading, section: s, lines: words } of partsOf(p.notes, p.sections)) {
    if (!s) { lines.push(...(heading === null ? [] : [`[${heading}]`]), ...words, ''); continue; }
    const ts = sectionSig(p, s), names = namesIn(p, s, { flats, spell: key }), now = names.key;
    lines.push(`[${s.name}]${s.repeat > 1 ? ` x${s.repeat}` : ''}${sameTs(ts, last) ? '' : ` ${tsFullLabel(ts)}`}${sameKey(now, lastKey) ? '' : ` ${noteName(now.tonic, names.flats)} ${MODES[now.mode].label}`}`);
    last = ts; lastKey = now;
    const bars = chartBars(s.chords, sectionTicks(s, p.timeSig), ts, names.flats, names.spell);
    // Empty bars at the end say nothing to somebody who plays from this.
    if (s.chords.length) while (bars.at(-1) === 'N.C.') bars.pop();
    if (!s.chords.length) { lines.push(`  ${bars.length} ${bars.length === 1 ? 'bar' : 'bars'} without chords`, ...words, ''); continue; }
    const width = Math.max(8, ...bars.map((b) => b.length));
    for (let i = 0; i < bars.length; i += BARS_PER_LINE) lines.push(`| ${bars.slice(i, i + BARS_PER_LINE).map((b) => b.padEnd(width)).join(' | ')} |`);
    if (s.chords.length) lines.push(`  ${s.chords.map((c) => romanNumeral(c, now.tonic, now.mode)).join('  ')}`);
    lines.push(...(words.length ? ['', ...words] : []), '');
  }
  lines.push('Made with StageWrite');
  return lines.join('\n');
}
