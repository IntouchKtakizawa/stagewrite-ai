// Reads a request in plain words, such as "a dark trap beat at 145 BPM with deep 808s". These are rules and not
// a model: every word is either understood, and said back with what was made of it, or handed back as ignored.
import { clampBpm, FLAT_NAMES, SHARP_NAMES, MODES, type ModeId } from '../theory';
import { clamp } from './place';
import { ROLE_LABEL } from './sound';
import { defaultsFor, STYLE } from './styles';
import { ROLES, type GenMood, type GenSettings, type Role, type SectionKind, type StyleId } from './types';

export interface ReadRequest {
  settings: GenSettings;
  /** What was made of which words, in the order of the text. */
  understood: { words: string; meaning: string }[];
  /** Words that had no effect, including names of artists and songs, which are not imitated. */
  ignored: string[];
}

const LONGEST = 2000;

// ---------- words ----------

const STYLE_WORDS: [RegExp, StyleId][] = [
  [/(?:uk |ny |brooklyn |chicago )?drill/, 'drill'], [/(?:melodic|emo|sad|guitar) rap|sing(?:ing)?[ -]rap/, 'melodicrap'], [/trap/, 'trap'], [/boom[ -]?bap|old[ -]school hip[ -]?hop|90s hip[ -]?hop/, 'boombap'], [/lo[ -]?fi(?: hip[ -]?hop)?|chillhop/, 'lofi'], [/hip[ -]?hop/, 'hiphop'], [/free[ -]?style/, 'freestyle'], [/rap/, 'rap'],
  [/neo[ -]?soul/, 'neosoul'], [/alt(?:ernative)?[ -]?(?:r ?& ?b|rnb)|dark (?:r ?& ?b|rnb)/, 'altrnb'], [/r ?& ?b|rnb|r and b/, 'rnb'], [/indie(?:[ -](?:pop|rock|folk))?|bedroom[ -]pop/, 'indie'], [/film (?:score|music)|soundtrack|(?:orchestral|cinematic) (?:score|music|piece)|trailer/, 'cinematic'], [/synth[ -]?wave|retro[ -]?wave|outrun/, 'synthwave'], [/electro[ -]?pop|synth[ -]?pop/, 'electropop'], [/(?:(?:modern|piano|guitar|dance) )?pop(?! smoke)(?: song)?/, 'pop'], [/(?:deep |tech |acid |classic )?house/, 'house'], [/techno/, 'techno'], [/edm|big[ -]room|electronic dance(?: music)?|festival/, 'edm'], [/experimental|avant[ -]garde/, 'experimental'],
];
const MOOD_WORDS: [RegExp, GenMood][] = [
  [/dark|sinister|evil|ominous|gloomy|moody|menacing/, 'dark'], [/melanchol(?:ic|y)|sad|sorrowful|lonely|heartbroken|emotional|nostalgic/, 'melancholic'], [/chill(?:ed)?|relax(?:ed|ing)|laid[ -]back|mellow|calm|cozy|cosy/, 'chill'], [/dreamy|ethereal|atmospheric|ambient|floating|hazy/, 'dreamy'],
  [/romantic|sensual|sexy|smooth|intimate|love/, 'romantic'], [/uplifting|happy|hopeful|joyful|cheerful|feel[ -]good|sunny|bright|positive/, 'uplifting'], [/energetic|upbeat|hype|lively|exciting/, 'energetic'], [/aggressive|angry|hard(?:[ -]hitting)?|gritty|heavy|raw/, 'aggressive'], [/cinematic|epic|dramatic|orchestral/, 'cinematic'], [/mysterious|eerie|spooky|strange|haunting/, 'mysterious'],
];
const SECTION_WORDS: [RegExp, SectionKind][] = [[/pre[ -]?(?:chorus(?:es)?|hooks?)/, 'pre'], [/intro(?:duction)?|opening/, 'intro'], [/outro|ending/, 'outro'], [/bridge/, 'bridge'], [/build(?:[ -]?up)?s?/, 'build'], [/drops?/, 'drop'], [/break[ -]?downs?/, 'breakdown'], [/hooks?|chorus(?:es)?/, 'hook'], [/verses?/, 'verse']];
const MANNERS: [RegExp, 'cinematic' | 'sparse' | 'long'][] = [[/cinematic|epic|dramatic|orchestral/, 'cinematic'], [/sparse|minimal|stripped(?:[ -](?:back|down))?|quiet|simple/, 'sparse'], [/long|extended|slow/, 'long']];

/** An instrument: where it can play, and its sound there. The first free part is taken. */
type Instrument = [words: RegExp, plays: Partial<Record<Role, string>>];
const INSTRUMENTS: Instrument[] = [
  [/felt pianos?/, { chords: 'piano-felt', lead: 'piano-felt' }], [/upright pianos?/, { chords: 'rec-piano-upright', lead: 'rec-piano-upright' }], [/electric pianos?|rhodes|e[ -]pianos?|wurli(?:tzer)?/, { chords: 'ep-tine', lead: 'ep-bell-keys' }], [/(?:grand )?pianos?/, { chords: 'grand-salamander', lead: 'grand-salamander', arp: 'piano-felt' }], [/keys|keyboards?/, { chords: 'ep-tine' }],
  [/acoustic guitars?|steel[ -]string guitars?|folk guitars?/, { chords: 'guitar-steel', lead: 'guitar-steel' }], [/nylon guitars?|spanish guitars?|classical guitars?/, { lead: 'guitar-nylon', chords: 'guitar-nylon', arp: 'guitar-nylon' }], [/jazz guitars?/, { chords: 'guitar-jazz', lead: 'guitar-jazz' }], [/(?:electric )?guitars?/, { lead: 'guitar-electric', chords: 'guitar-electric', arp: 'guitar-electric' }],
  [/strings?|orchestra/, { pad: 'string-section', chords: 'string-section', counter: 'string-section', lead: 'rec-violin' }], [/violins?/, { lead: 'rec-violin', counter: 'rec-violin' }], [/cellos?/, { counter: 'rec-cello', lead: 'rec-cello' }], [/choirs?|voices?/, { pad: 'choir-oo', counter: 'choir-ah', chords: 'choir-ah' }],
  [/flutes?/, { lead: 'rec-flute', counter: 'rec-flute' }], [/clarinets?/, { lead: 'rec-clarinet', counter: 'rec-clarinet' }], [/trumpets?/, { lead: 'rec-trumpet', counter: 'rec-trumpet' }], [/sax(?:ophone)?s?/, { lead: 'sax-alto', counter: 'sax-alto' }], [/brass|horns?/, { counter: 'brass-section', lead: 'brass-section', chords: 'brass-stab' }],
  [/music box(?:es)?/, { lead: 'music-box', arp: 'music-box' }], [/bells?/, { lead: 'bell-fm', arp: 'tine-bells', counter: 'bell-fm-ice' }], [/kalimbas?/, { lead: 'rec-kalimba', arp: 'rec-kalimba' }], [/marimbas?/, { arp: 'rec-marimba', lead: 'rec-marimba' }], [/vibraphones?|vibes/, { lead: 'rec-vibraphone', counter: 'rec-vibraphone', chords: 'vibraphone-dry' }], [/harps?/, { arp: 'rec-harp', lead: 'rec-harp' }], [/plucks?/, { arp: 'pluck-saw', lead: 'pluck-glass' }],
  [/organs?/, { chords: 'organ-jazz', pad: 'organ-flutes' }], [/synth pads?|pads?/, { pad: 'pad-warm' }], [/arp(?:eggio|eggiator)?s?/, { arp: 'pluck-saw' }], [/synth leads?|leads?/, { lead: 'lead-saw' }], [/synths?(?![ -]?(?:wave|pop))|synthesi[sz]ers?/, { chords: 'keys-poly', lead: 'lead-saw', pad: 'pad-warm' }],
  [/sitars?/, { lead: 'sitar' }], [/kotos?/, { lead: 'koto' }], [/shakuhachi/, { lead: 'shakuhachi' }], [/theremins?/, { lead: 'lead-theremin' }],
];
const BASSES: [RegExp, string | null][] = [[/808s?|eight[ -]?o[ -]?eights?/, 'bass-boom'], [/reese(?: bass)?/, 'bass-reese'], [/acid bass(?:line)?/, 'bass-acid-saw'], [/upright bass|double bass/, 'rec-bass-upright'], [/slap bass/, 'bass-slap'], [/fretless bass/, 'bass-fretless'], [/bass guitar|electric bass/, 'rec-bass-finger'], [/synth bass/, 'bass-round'], [/sub[ -]?bass|subs?/, 'bass-sub-warm'], [/bass(?:[ -]?lines?)?|low end/, null]];
/** Parts by what people call them, for leaving them out or for having nothing else. */
const PART_WORDS: [RegExp, Role[]][] = [
  [/drums?|beats?|drum kit/, ['drums', 'percussion']], [/percussion|congas?|bongos?|shakers?|tambourines?/, ['percussion']], [/bass(?:[ -]?lines?)?|808s?/, ['bass']], [/melod(?:y|ies)|leads?|tunes?/, ['lead', 'counter']], [/counter[ -]?melod(?:y|ies)/, ['counter']],
  [/chords?|keys|harmony|pianos?/, ['chords']], [/pads?|strings/, ['pad']], [/arp(?:eggio|eggiator)?s?/, ['arp']], [/textures?|noise|ambience/, ['texture']], [/fx|effects|risers?|transitions?|sweeps?/, ['transitions']],
];
const KITS: [RegExp, string][] = [[/acoustic|live|real/, 'studio'], [/electronic|electro/, 'electro'], [/dusty|vintage|vinyl/, 'dusty'], [/trap/, 'trap'], [/house/, 'house'], [/techno/, 'techno'], [/gated|80s|eighties/, 'gated'], [/industrial|distorted/, 'industrial'], [/brushed|jazz/, 'brushes'], [/8[ -]?bit|chip(?:tune)?/, 'chip']];
/** Words that say nothing about the music on their own. */
const FILLER = new Set('a an the and or with of at in on for to from me my us you your please generate make create write compose produce build give want wants need would like d i im is it its that this there be have has having song songs track tracks beat beats music instrumental piece tune one some any very really quite bit little kind sort type style vibe vibes feel feeling mood sound sounds sounding using use include including featuring feature add plus also but so as by around about roughly approximately approx long lasting length duration minutes key tempo bpm where which then into over under through let can could should something thing nice good great cool lots lot more full'.split(' '));

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const any = (...lists: readonly (readonly [RegExp, ...unknown[]])[][]) => lists.flat().map(([r]) => r.source).join('|');
const find = <T,>(list: readonly (readonly [RegExp, T])[], word: string): T | undefined => list.find(([r]) => new RegExp(`^(?:${r.source})$`, 'i').test(word.trim()))?.[1];

// ---------- reading ----------

export function readRequest(text: string, base?: GenSettings): ReadRequest {
  const source = text.slice(0, LONGEST).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s/g, ' ');
  const notes: { at: number; words: string; meaning: string }[] = [], ignored: { at: number; words: string }[] = [], changes: ((s: GenSettings) => void)[] = [];
  let left = source;
  // Words that were read are blanked out, so that "trap" is not read a second time as "rap", or "piano" as a style.
  const blank = (at: number, n: number) => { left = left.slice(0, at) + '\u0001'.repeat(n) + left.slice(at + n); };
  /** Call `means` for every match of whole words. What it returns is what the words mean; null leaves them for a later rule. */
  const read = (pattern: string, means: (m: RegExpExecArray) => string | null, flags = 'gi') => {
    const r = new RegExp(`(?<![\\p{L}\\p{N}#&])(?:${pattern})(?![\\p{L}\\p{N}#&])`, `${flags}u`);
    for (let m = r.exec(left); m; m = r.exec(left)) {
      const meaning = m[0] ? means(m) : null;
      if (meaning === null) { if (!m[0]) r.lastIndex++; continue; }
      notes.push({ at: m.index, words: source.slice(m.index, m.index + m[0].length).trim(), meaning });
      blank(m.index, m[0].length);
      r.lastIndex = m.index + m[0].length;
    }
  };
  const drop = (at: number, words: string) => { const lead = words.length - words.trimStart().length; ignored.push({ at: at + lead, words: words.trim() }); blank(at, words.length); };

  // Names first. Nothing in them may be taken for a wish, and nobody is imitated.
  const known = new RegExp(`^(?:${any(STYLE_WORDS.filter(([, s]) => s !== 'pop'), MOOD_WORDS, INSTRUMENTS, BASSES)}|melodic|simple|fast|slow|hard)$`, 'i');
  for (const m of [...left.matchAll(/((?:[\p{L}\p{N}$.'&-]+ ){1,4})type[ -]beats?\b/giu)]) {
    const words = m[1].trim().split(' '), from = words.findLastIndex((w) => known.test(w) || FILLER.has(w.toLowerCase())) + 1, name = words.slice(from).join(' ');
    if (name) drop(m.index + m[1].lastIndexOf(name), name);
  }
  const NAME = "[\\p{L}\\p{N}$][\\p{L}\\p{N}$.'&-]*", STOP = '(?:with|at|in|but|and|that|for|using|featuring|who|which|on|without)\\b';
  for (const m of [...left.matchAll(new RegExp(`\\b(in the (?:style|vein|spirit) of|inspired by|influenced by|reminiscent of|sound(?:s|ing)? like|similar to|à la|a la|like)\\s+(?:the (?:song|track|artist|band|producer|music of)\\s+)?((?!${STOP})${NAME}(?:\\s+(?!${STOP})${NAME}){0,4}(?:\\s+(?:and|&)\\s+\\p{Lu}${NAME})?)`, 'giu'))]) {
    // "Like a trap beat" names a style, and that is a wish like any other.
    if (m[2].split(' ').some((w) => known.test(w)) || /^(?:an?|this|that|it|something|to)\b/i.test(m[2])) continue;
    drop(m.index, m[0]);
  }
  for (const m of [...left.matchAll(/\b(?:by|from)\s+\p{Lu}[\p{L}\p{N}$.'&-]*(?:\s+\p{Lu}[\p{L}\p{N}$.'&-]*){0,3}|"[^"]{1,80}"/gu)]) drop(m.index, m[0]);

  // Numbers.
  let bpm = false, seconds = false;
  const pace = (n: number) => { if (bpm || n < 20 || n > 400) return null; bpm = true; const v = clampBpm(n); changes.push((s) => { s.bpm = v; }); return `${v} BPM`; };
  read('(?:at |around |about )?(\\d{2,3})(?:\\.\\d+)?[ -]?(?:bpm|beats per minute)', (m) => pace(Number(m[1])));
  read('(?:bpm|tempo)(?: of| is| at|:|=)? ?(\\d{2,3})', (m) => pace(Number(m[1])));
  const last = (n: number) => { if (seconds || n < 1) return null; seconds = true; const v = Math.round(clamp(n, 8, 900)); changes.push((s) => { s.seconds = v; }); return `About ${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')} long`; };
  read('(\\d{1,2}):([0-5]\\d)(?:[ -]?(?:minutes?|mins?|long))?', (m) => last(Number(m[1]) * 60 + Number(m[2])));
  const count = (x: string) => NUMBERS[x.toLowerCase()] ?? Number(x.replace(',', '.')), many = `(\\d+(?:[.,]\\d+)?|${Object.keys(NUMBERS).join('|')})`;
  read('half a minute', () => last(30));
  read('(?:an?|one) minute and a half', () => last(90));
  read(`${many}(?: and a half)[ -]?minutes?`, (m) => last((count(m[1]) + 0.5) * 60));
  read(`(?:${many}[ -]?(?:minutes?|mins?)|(\\d{1,2})m)(?:(?: and)? (\\d{1,2})[ -]?(?:seconds?|secs?|s))?(?: long)?`, (m) => last(count(m[1] ?? m[2]) * 60 + Number(m[3] ?? 0)));
  read('(?!808)(\\d{1,3})[ -]?(?:seconds?|secs?|s)(?: long)?', (m) => last(Number(m[1])));
  read('at (\\d{2,3})', (m) => pace(Number(m[1])));
  const percent = (words: string, key: 'energy' | 'swing' | 'complexity', label: string) => read(`(?:${words})(?: of| at|:)? ?(\\d{1,3}) ?%?|(\\d{1,3}) ?% (?:${words})`, (m) => { const v = clamp(Number(m[1] ?? m[2]) / 100); changes.push((s) => { s[key] = v; }); return `${label} ${Math.round(v * 100)}%`; });
  percent('energy', 'energy', 'Energy'); percent('swing', 'swing', 'Swing'); percent('complexity', 'complexity', 'Complexity');

  // Key and mode. A small "a" is an article unless a mode follows it.
  let keyed = false, moded = false;
  const MODE_WORD = 'harmonic minor|natural minor|major|minor|maj|min|dorian|mixolydian|lydian|phrygian|aeolian|ionian';
  const modeOf = (w: string): ModeId => { const x = w.toLowerCase(); return x === 'harmonic minor' ? 'harmonic' : x === 'maj' || x === 'ionian' || x === 'major' ? 'major' : Object.hasOwn(MODES, x) ? (x as ModeId) : 'minor'; };
  const setMode = (mode: ModeId) => { moded = true; changes.push((s) => { s.mode = mode; }); };
  const setKey = (letter: string, sign: string | undefined, mode: ModeId | null) => {
    if (keyed) return null;
    keyed = true;
    const down = /b|♭|flat/i.test(sign ?? ''), up = /#|♯|sharp/i.test(sign ?? ''), tonic = (SHARP_NAMES.indexOf(letter.toUpperCase()) + (up ? 1 : down ? 11 : 0)) % 12;
    changes.push((s) => { s.tonic = tonic; });
    if (mode) setMode(mode);
    return `Key of ${down ? FLAT_NAMES[tonic] : SHARP_NAMES[tonic]}${mode ? ` ${MODES[mode].label.toLowerCase()}` : ''}`;
  };
  read(`(?:in )?an? (major|minor) key`, (m) => { setMode(modeOf(m[1])); return `A ${m[1].toLowerCase()} key`; });
  const SIGN = '(?: ?(#|♯|♭|b|[ -]?sharp|[ -]?flat))?';
  read(`(?:in (?:the key of )?|key of |key:? )?([a-g])${SIGN}[ -]?(${MODE_WORD})`, (m) => (m[1] === 'a' && !m[2] && !/^(?:in|key)/i.test(m[0]) ? null : setKey(m[1], m[2], modeOf(m[3]))));
  read(`(?:in (?:the key of )?|key of |key:? )?([A-G])(#|♯|♭|b)?m`, (m) => setKey(m[1], m[2], 'minor'), 'g');
  read(`(?:[Ii]n (?:the key of )?|[Kk]ey of |[Kk]ey:? )([A-G])(?: ?(#|♯|♭|b| sharp| flat))?`, (m) => setKey(m[1], m[2], null), 'g');
  read(`(?:${MODE_WORD})(?: mode| scale| key)?`, (m) => { if (moded) return null; const mode = modeOf(m[0].replace(/ (?:mode|scale|key)$/i, '')); setMode(mode); return `${MODES[mode].label} scale`; });

  // What is to be left out, or is all there should be.
  const out = new Set<Role>(), wantedRoles = new Set<Role>(), partList = `(?:${any(PART_WORDS)})(?:(?:,? (?:and|or|nor) |, ?| & )(?:any |the |no )?(?:${any(PART_WORDS)}))*`;
  const rolesIn = (words: string) => [...words.matchAll(new RegExp(`\\b(?:${any([...PART_WORDS].reverse())})\\b`, 'gi'))].flatMap((m) => find(PART_WORDS, m[0]) ?? []);
  const names = (roles: readonly Role[]) => [...new Set(roles)].map((r) => ROLE_LABEL[r].toLowerCase()).join(', ');
  read('(?:no|without(?: any)?|minus) (?:vocals?|voices?|singing|lyrics|words|rapping)|instrumental', () => 'Instrumental, as every generated song is');
  read(`(?:no|without(?: any| the)?|minus(?: the)?|skip(?: the)?|leave out(?: the)?|remove(?: the)?|don't (?:add|use|include)(?: any)?|drop the) (${partList})`, (m) => { const roles = rolesIn(m[1]); roles.forEach((r) => out.add(r)); return `Without ${names(roles)}`; });
  read(`(?:only|just) (${partList})|(${partList}) only`, (m) => { const words = m[1] ?? m[2], roles = rolesIn(words).filter((r) => r !== 'percussion' || /perc|conga|bongo|shaker|tamb/i.test(words)); changes.push((s) => { s.roles = ROLES.filter((r) => roles.includes(r)); }); return `Only ${names(roles)}`; });

  // Sections by name, with how they should be.
  read(`(?:(${any(MANNERS)})[ ,-]+)?(${any(SECTION_WORDS)})`, (m) => {
    const section = find(SECTION_WORDS, m[2])!, manner = m[1] ? find(MANNERS, m[1]) : undefined;
    changes.push((s) => { s.wants = [...s.wants.filter((w) => w.section !== section), { section, ...(manner ? { manner } : {}) }].slice(0, 8); });
    if (manner === 'cinematic') for (const r of ['chords', 'pad', 'texture', 'transitions'] as const) wantedRoles.add(r);
    return { cinematic: `Cinematic ${section}: wide chords and a slow rise, without drums`, sparse: `Sparse ${section} with few parts`, long: `Long ${section}` }[manner as 'long'] ?? `A ${section} in the song`;
  });

  // Hats and drums.
  read('(?:(?:fast|rapid|quick|busy|crazy|rolling|triplet|intricate|skittering)[ ,-]+)*(?:(?:hi[ -]?)?hats?|hi[ -]hats?)(?: rolls?)?|(?:hat|drum) rolls', (m) => {
    const much = /fast|rapid|quick|busy|crazy|rolling|triplet|intricate|skitter|roll/i.test(m[0]);
    wantedRoles.add('drums');
    changes.push((s) => { s.drumVariation = Math.max(s.drumVariation, much ? 0.9 : 0.5); });
    return much ? 'Many rolls of the hi-hat' : 'Hi-hats in the drums';
  });
  const kitWords = any(KITS), DRUM_ADJ = `${kitWords}|simple|steady|minimal|basic|busy|complex|varied|punchy|hard(?:[ -]hitting)?|heavy|big|soft|light|fast|deep|tight`;
  read(`((?:(?:${DRUM_ADJ})[ ,-]+)*)(?:drums?|drum kit|percussion|congas?|bongos?|shakers?|tambourines?|claps?|snares?|kicks?)`, (m) => {
    const adj = m[1].split(/[ ,]+/).filter(Boolean), kit = adj.map((a) => find(KITS, a)).find(Boolean), side = /percussion|conga|bongo|shaker|tambourine/i.test(m[0]), said: string[] = [];
    wantedRoles.add(side ? 'percussion' : 'drums');
    if (kit && !side) { changes.push((s) => { s.sounds.drums = kit; }); said.push(`on the ${kit} kit`); }
    if (adj.some((a) => /simple|steady|minimal|basic/i.test(a))) { changes.push((s) => { s.drumVariation = 0.12; }); said.push('that stay steady'); }
    if (adj.some((a) => /busy|complex|varied|fast/i.test(a))) { changes.push((s) => { s.drumVariation = 0.85; }); said.push('with many changes'); }
    if (adj.some((a) => /punchy|hard|heavy|big/i.test(a))) { changes.push((s) => { s.energy = Math.max(s.energy, 0.8); }); said.push('that hit hard'); }
    if (adj.some((a) => /soft|light/i.test(a))) { changes.push((s) => { s.energy = Math.min(s.energy, 0.35); }); said.push('played softly'); }
    return [side ? 'Percussion' : 'Drums', ...said].join(' ');
  });

  // The bass.
  let weight: number | null = null;
  const BASS_ADJ = 'deep|heavy|big|fat|huge|booming|thick|strong|light|soft|subtle|clean|fuzzy|distorted|dirty|gritty|sliding|gliding|slides?|short|punchy|bright|warm|long|hard|rolling|driving|massive';
  read(`((?:(?:${BASS_ADJ})[ ,-]+)*)(${any(BASSES)})`, (m) => {
    const adj = m[1].toLowerCase(), big = /deep|heavy|big|fat|huge|boom|thick|strong|massive|hard/.test(adj), small = /light|soft|subtle/.test(adj), named = find(BASSES, m[2]), boom = named === 'bass-boom';
    wantedRoles.add('bass');
    const sound = boom ? (/slid|glid/.test(adj) ? 'bass-boom-slide' : /distort|dirty|gritty|hard/.test(adj) ? 'bass-boom-dirty' : /fuzz/.test(adj) ? 'bass-boom-fuzz' : /punchy/.test(adj) ? 'bass-boom-punch' : /short/.test(adj) ? 'bass-boom-short' : /clean/.test(adj) ? 'bass-boom-clean' : /warm/.test(adj) ? 'bass-boom-warm' : /bright/.test(adj) ? 'bass-boom-bright' : /deep|big|huge|massive|long/.test(adj) ? 'bass-boom-deep' : named) : named;
    if (sound) changes.push((s) => { s.sounds.bass = sound; });
    if (big || small) { weight = big ? 0.92 : 0.25; changes.push((s) => { s.bassWeight = weight!; }); }
    return `${big ? 'Heavy' : small ? 'Light' : 'A'} ${boom ? '808' : 'bass'}${/slid|glid/.test(adj) ? ' that slides' : /distort|dirty|gritty/.test(adj) ? ' with distortion' : ''}`;
  });

  // Instruments, with the part they are given.
  const SOFT = 'atmospheric|ambient|dreamy|ethereal|soft|warm|dark|sad|emotional|lush|gentle|haunting|mellow|melancholic|cinematic|epic|jazzy|dusty|bright|plucky|plucked|smooth|eerie|beautiful|catchy|simple|busy|fast';
  const taken = new Set<Role>();
  /** A mood that was only said of an instrument. It counts for the song when no other is named. */
  let lent: { mood: GenMood; words: string } | null = null;
  read(`((?:(?:${SOFT})[ ,-]+)*)(${any(INSTRUMENTS)})(?: (melod(?:y|ies)|leads?|solos?|riffs?|hooks?|chords?|stabs?|pads?|arp(?:eggio)?s?))?`, (m) => {
    const plays = find(INSTRUMENTS, m[2]), adj = m[1].toLowerCase(), tail = m[3]?.toLowerCase() ?? '';
    if (!plays) return null;
    const asked: Role | null = /melod|lead|solo|riff|hook/.test(tail) ? 'lead' : /chord|stab/.test(tail) ? 'chords' : /pad/.test(tail) ? 'pad' : /arp/.test(tail) ? 'arp' : null, free = (Object.keys(plays) as Role[]).filter((r) => !taken.has(r));
    const role = asked && !taken.has(asked) ? asked : free[0];
    if (!role) return null;
    taken.add(role); wantedRoles.add(role);
    let sound = plays[role] ?? Object.values(plays)[0]!;
    const colour = adj.split(/[ ,]+/).map((w) => find(MOOD_WORDS, w)).find(Boolean);
    if (colour) lent ??= { mood: colour, words: m[0].trim() };
    const piano = /pianos?$/i.test(m[2]), far = /atmospheric|ambient|dreamy|ethereal|haunting|eerie|cinematic/.test(adj);
    if (piano && sound === 'grand-salamander') sound = /soft|gentle|mellow|dusty|old/.test(adj) ? 'rec-piano-upright' : sound;
    if (/strings?/i.test(m[2]) && /pluck/.test(adj)) sound = 'strings-pluck';
    if (/pads?$/i.test(m[2])) sound = /dark|eerie|haunting/.test(adj) ? 'pad-dark' : far ? 'pad-space' : /lush/.test(adj) ? 'pad-super' : sound;
    changes.push((s) => { s.sounds[role] = sound; });
    // A word such as atmospheric asks for space around the instrument, which the bed of sound gives.
    if (far) wantedRoles.add('texture');
    if (/simple/.test(adj) && role === 'lead') changes.push((s) => { s.melodyComplexity = 0.2; });
    if (/busy|fast/.test(adj) && role === 'lead') changes.push((s) => { s.melodyComplexity = 0.85; });
    const noun = m[2].toLowerCase();
    return `${noun[0].toUpperCase()}${noun.slice(1)} for the ${ROLE_LABEL[role].toLowerCase()}${far ? ', with a bed of sound behind it' : ''}`;
  });

  // How the tune, the harmony and the beat should be.
  read('(simple|catchy|slow|sparse|busy|complex|intricate|fast|strong|beautiful|memorable)[ ,-]+(?:melod(?:y|ies)|tunes?|leads?)|melod(?:y|ies)|melodic', (m) => {
    const v = /simple|slow|sparse/i.test(m[0]) ? 0.2 : /busy|complex|intricate|fast/i.test(m[0]) ? 0.85 : /catchy|memorable/i.test(m[0]) ? 0.45 : 0.62;
    wantedRoles.add('lead'); changes.push((s) => { s.melodyComplexity = v; });
    return v < 0.3 ? 'A simple melody' : v > 0.8 ? 'A busy melody' : 'A melody that leads';
  });
  read('(simple|basic|rich|jazzy|complex|lush|extended)[ ,-]+(?:chords?|harmon(?:y|ies)|chord progressions?)|jazzy|chords?|chord progressions?', (m) => {
    const v = /simple|basic/i.test(m[0]) ? 0.18 : /rich|jazzy|complex|lush|extended/i.test(m[0]) ? 0.8 : null;
    wantedRoles.add('chords'); if (v !== null) changes.push((s) => { s.complexity = v; });
    return v === null ? 'Chords in the song' : v < 0.3 ? 'Simple chords' : 'Rich chords';
  });
  read('vinyl(?: crackle| noise)?|tape(?: hiss| noise)?|crackle|textures?|ambience|rain|noise', () => { wantedRoles.add('texture'); changes.push((s) => { s.sounds.texture = 'fx-surf'; }); return 'A bed of noise behind the music'; });
  read('risers?|sweeps?|impacts?|transitions?|sound effects|fx', () => { wantedRoles.add('transitions'); return 'Transitions between the sections'; });
  read('(?:(heavy|strong|hard|light|slight|subtle|triplet|no|without)[ ,-]+)?(?:swing|swung|swinging|shuffled?|groovy|bouncy)|(?:dead )?straight(?: (?:beat|rhythm|feel|time))?', (m) => {
    const v = /straight|^no |without/i.test(m[0]) ? 0 : /triplet/i.test(m[0]) ? 1 : /heavy|strong|hard/i.test(m[0]) ? 0.8 : /light|slight|subtle|groovy|bouncy/i.test(m[0]) ? 0.3 : 0.55;
    changes.push((s) => { s.swing = v; });
    return v ? `Swing ${Math.round(v * 100)}%` : 'Straight, without swing';
  });
  read('(?:(high|low|medium|maximum|max)[ -]energy)|intense|powerful|gentle|soft|quiet', (m) => { const v = /high|max|intense|powerful/i.test(m[0]) ? 0.9 : /medium/i.test(m[0]) ? 0.55 : 0.25; changes.push((s) => { s.energy = v; }); return `${v > 0.8 ? 'High' : v > 0.5 ? 'Medium' : 'Low'} energy`; });

  // The style and the mood are read after the phrases that have such a word inside them.
  let style: StyleId | null = null, mood: GenMood | null = null;
  read(any(STYLE_WORDS), (m) => { if (style) return null; style = find(STYLE_WORDS, m[0])!; return `${STYLE[style].label} style`; });
  read(any(MOOD_WORDS), (m) => { if (mood) return null; mood = find(MOOD_WORDS, m[0])!; return `${mood[0].toUpperCase()}${mood.slice(1)} mood`; });
  read('(minimal(?:ist)?|simple|sparse|complex|intricate|detailed|layered)', (m) => { const v = /complex|intric|detail|layer/i.test(m[0]) ? 0.8 : 0.2; changes.push((s) => { s.complexity = v; }); return v > 0.5 ? 'Many details' : 'Few details'; });
  read('(up[ -]?tempo|fast(?:er)?|quick|down[ -]?tempo|slow(?:er)?)(?: tempo)?', (m) => { if (bpm) return null; bpm = true; const up = /up|fast|quick/i.test(m[0]); changes.push((s) => { const [low, high] = STYLE[s.style].bpm; s.bpm = Math.round(up ? high : low); }); return up ? 'A fast tempo for the style' : 'A slow tempo for the style'; });
  read('short', () => last(60));
  read('long', () => last(240));

  // What is left was not understood. Words that only hold a sentence together are not worth a mention.
  const rest = /[\p{L}\p{N}#&'$%.-]+(?: +[\p{L}\p{N}#&'$%.-]+)*/gu;
  for (const m of left.matchAll(rest)) {
    let run: string[] = [], at = m.index, from = at;
    const flush = () => { if (run.length) ignored.push({ at: from, words: run.join(' ') }); run = []; };
    for (const w of m[0].split(' ')) { const word = w.replace(/^[.'-]+|[.'-]+$/g, ''); if (!word || FILLER.has(word.toLowerCase().replace("'", ''))) flush(); else { if (!run.length) from = at; run.push(word); } at += w.length + 1; }
    flush();
  }

  const borrowed = lent as { mood: GenMood; words: string } | null;
  if (!mood && !base && borrowed) { mood = borrowed.mood; const note = notes.find((n) => n.words === borrowed.words); if (note) note.meaning += `, and a ${mood} mood`; }
  const chosen: StyleId = style ?? base?.style ?? 'hiphop', feel: GenMood = mood ?? (style || !base ? STYLE[chosen].usual.mood : base.mood);
  const start = defaultsFor(chosen, feel), fresh = !base || (style !== null && style !== base.style);
  // A new style brings its own tempo, parts and habits. Length and key are kept from what was there.
  const settings: GenSettings = structuredClone(fresh ? { ...start, ...(base ? { seconds: base.seconds, tonic: base.tonic } : {}) } : { ...base, style: chosen, mood: feel, ...(mood && mood !== base.mood ? { mode: start.mode } : {}) });
  for (const change of changes) change(settings);
  settings.roles = ROLES.filter((r) => (settings.roles.includes(r) || wantedRoles.has(r)) && !out.has(r));
  return { settings, understood: notes.sort((a, b) => a.at - b.at).map(({ words, meaning }) => ({ words, meaning })), ignored: [...new Set(ignored.sort((a, b) => a.at - b.at).map((x) => x.words))] };
}
