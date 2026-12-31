import { Fragment } from 'react';
import { Sym } from '../../components/Sym';
import { chordSymbol } from '../../music/theory';
import { barTicks, PPQ } from '../../music/timing';
import { namesIn } from '../../state/keys';
import { sectionSig, type Project, type Section } from '../../state/project';
import { ownText } from '../arrange/useMetre';
import { partsOf } from './lyrics';

/** The chords of a section, bar by bar. A bar without a new chord carries the last one on. */
function chordBars(section: Section, bar: number, name: (c: Section['chords'][number]) => string): string[] {
  const out: string[][] = [];
  let at = 0;
  for (const c of section.chords) { const b = Math.floor(at / bar); (out[b] ??= []).push(name(c)); at += c.beats * PPQ; }
  return Array.from({ length: Math.ceil(at / bar) }, (_, i) => out[i]?.join(' ') ?? '%');
}

export interface SheetProps { song: Project; flats: boolean; spell?: Pick<Project, 'tonic' | 'mode'>; /** On paper nothing is said about headings that name no section. */ paper?: boolean }

/** The words of a song with the chords of each section above them. */
export function Sheet({ song: p, flats, spell, paper }: SheetProps) {
  return (
    <article>
      {partsOf(p.notes, p.sections).map(({ heading, section: s, lines }, i) => {
        if (s && !lines.length && !s.chords.length) return null;
        const names = namesIn(p, s ?? undefined, { flats, spell }), bars = s ? chordBars(s, barTicks(sectionSig(p, s)), (c) => chordSymbol(c, names.flats, names.spell)) : [], own = s ? ownText(p, p.sections.indexOf(s), spell ? undefined : flats) : '';
        return (
          <section key={i}>
            {heading && <h2>{heading}</h2>}
            {own && <p className="ly-own">{own}</p>}
            {heading && !s && !paper && <p className="ly-none">No section of this song has this name.</p>}
            {bars.length > 0 && <p className="ly-chords" aria-label={`Chords, bar by bar: ${bars.map((x) => (x === '%' ? 'same' : x)).join(', ')}`}>{bars.map((x, k) => <span key={k} aria-hidden>{x.split(' ').map((y, j) => <Fragment key={j}>{j > 0 && ' '}<Sym symbol={y} /></Fragment>)}</span>)}</p>}
            {lines.map((l, k) => <p key={k}>{l || '\u00a0'}</p>)}
          </section>
        );
      })}
    </article>
  );
}
