// What someone may be looking for, as groups that are finer than the categories. A sound can be in several.

interface Listed { id: string; tags: readonly string[]; category: string }
const any = (...tags: string[]) => (s: Listed) => tags.some((t) => s.tags.includes(t));
const within = (category: string, ...tags: string[]) => (s: Listed) => s.category === category && any(...tags)(s);
/** Sounds whose tags do not say it. Those that begin with `band-` are the recordings of the band. */
const also = (holds: (s: Listed) => boolean, ...ids: string[]) => (s: Listed) => holds(s) || ids.includes(s.id);

export const KINDS: readonly [name: string, holds: (s: Listed) => boolean][] = [
  ['Piano', also(within('Keyboards', 'piano'), 'band-piano')], ['Electric piano', also(any('electric piano'), 'band-epiano')], ['Organ', also(within('Keyboards', 'organ'), 'band-organ')], ['Synth keys and stabs', any('synth keys', 'stab')],
  ['Strings', also(within('Orchestral', 'strings'), 'fm-strings', 'band-strings')], ['Brass', also(within('Orchestral', 'brass'), 'fm-brass')], ['Woodwind', also(any('woodwind'), 'fm-flute')], ['Choir and voices', any('choir', 'voice')],
  ['Synth lead', also(any('lead'), 'band-lead')], ['Pad', also(any('pad', 'texture'), 'band-pad')], ['Bass', any('bass')], ['808 bass', any('808')], ['Plucked', any('pluck', 'plucked', 'harp', 'plucked keys')],
  ['Bells', any('bell', 'bells keys')], ['Mallets', also(any('mallet'), 'band-vibraphone')], ['Guitar', any('guitar', 'guitars')],
  ['World', any('world', 'africa', 'indonesia', 'caribbean', 'china', 'japan', 'asia', 'hungary', 'india', 'folk')],
  ['Drums', any('drum kit')], ['Percussion', also(any('percussion'), 'perc-fm-block', 'perc-fm-tom', 'log-drum', 'steel-pan', 'gong', 'gamelan-low')], ['Effects', any('effect')],
];
