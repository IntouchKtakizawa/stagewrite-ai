// Puts a song together, and writes one part or one section of it anew. Both go the same way: the writers
// look at the song as it is, so a part that nobody touched comes out the same when it is written with its own seed.
import { emptyProject, withPlayers } from '../../state/project';
import { stamped } from '../../state/format';
import { resized } from '../../state/ripple';
import { LIMITS, playbackForGenre, sectionTicks, type Pad, type Pattern, type PatternBlock, type Project, type Section } from '../../state/schema';
import { DAW_LIMITS } from '../../state/daw';
import { layoutSong } from '../../audio/arrange';
import { parseSettings } from '../../state/generated';
import { clampBpm, uid, type MoodId } from '../theory';
import type { NoteDraft } from '../compose/line';
import { barTicks, COMMON_TIME } from '../timing';
import { writeBassPart } from './bass';
import { drumBars, kicksIn, percussionBars, type Stroke } from './drums';
import { writeForm, writeHarmony } from './form';
import { writeArpPart, writeChordPart, writePadPart, writeTexturePart, writeTransitionPart } from './keys';
import { writeCounterPart, writeLeadPart } from './melody';
import { paletteFor } from './palettes';
import { performanceOf, playerOf } from './players';
import { choose, contextOf, entryOf, S, sub, type Ctx, type Place } from './place';
import { busesFor, canPlay, homeOf, movesFor, patchFor, soundFor, ROLE_LABEL, stripsFor, trackFor } from './sound';
import { defaultsFor, STYLE } from './styles';
import { ROLES, type GenMood, type GenRecipe, type GenSettings, type Role, type SectionKind } from './types';

// ---------- one part ----------

type Part = { place: Place; notes?: NoteDraft[]; bars?: Stroke[][] }[];
/** Pads that are assumed for a drum part whose kit was replaced by something else. */
const ANY_KIT = [35, 36, 37, 38, 39, 42, 44, 46, 49, 51, 54, 56, 63, 64, 70].map((note) => ({ note }) as Pad);

function writePart(ctx: Ctx, role: Role, trackId: string, seed: number, tracks: Partial<Record<Role, string>>): Part {
  const patch = ctx.project.tracks.find((t) => t.id === trackId)?.patch, pads = patch?.type === 'pads' ? patch.pads : ANY_KIT, preset = patch?.type === 'synth' ? patch.preset : '';
  return ctx.places.map((place) => {
    if (!ctx.plays(role, place)) return { place };
    const part = write(place), span = entryOf(ctx, role, place);
    return part.notes && span ? { ...part, notes: part.notes.filter((n) => n.start >= span[0] && n.start < span[1]).map((n) => ({ ...n, dur: Math.min(n.dur, span[1] - n.start) })) } : part;
  });
  function write(place: Place): Part[number] {
    switch (role) {
      case 'drums': return { place, bars: drumBars(ctx, place, seed, pads) };
      case 'percussion': return { place, bars: percussionBars(ctx, place, seed, pads) };
      case 'bass': return { place, notes: writeBassPart(ctx, place, seed, kicksIn(ctx, place, tracks.drums)) };
      case 'chords': return { place, notes: writeChordPart(ctx, place, seed, patch) };
      case 'pad': return { place, notes: writePadPart(ctx, place, seed, patch) };
      case 'arp': return { place, notes: writeArpPart(ctx, place, seed) };
      case 'texture': return { place, notes: writeTexturePart(ctx, place, seed, homeOf(preset), preset.startsWith('fx-')) };
      case 'transitions': return { place, notes: writeTransitionPart(ctx, place, seed, patch?.type === 'pads' ? { kit: new Set(patch.pads.map((p) => p.note)) } : { home: homeOf(preset), rises: preset.startsWith('fx-riser') }) };
      case 'lead': return { place, notes: writeLeadPart(ctx, place, seed, patch) };
      case 'counter': return { place, notes: writeCounterPart(ctx, place, seed, tracks.lead === undefined ? [] : ctx.project.sections.find((s) => s.id === place.id)?.notes[tracks.lead] ?? [], patch) };
    }
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Bars as patterns of up to four bars. What repeats is written once, so that a change to it is heard everywhere. */
function patternsOf(bars: readonly Stroke[][], steps: number): { at: number; bars: number; round: Stroke[][] }[] {
  const size = Math.max(1, Math.min(4, Math.floor(DAW_LIMITS.steps / steps))), out: { at: number; bars: number; round: Stroke[][] }[] = [];
  for (let at = 0; at < bars.length; at += size) {
    let round = bars.slice(at, at + size);
    const length = round.length;
    while (round.length % 2 === 0 && same(round.slice(0, round.length / 2), round.slice(round.length / 2))) round = round.slice(0, round.length / 2);
    const was = out.at(-1);
    if (was && same(was.round, round) && was.bars % round.length === 0) was.bars += length; else out.push({ at, bars: length, round });
  }
  return out.filter((x) => x.round.some((b) => b.length));
}

/** The song without the blocks of one track in some stretches. A block that reaches out of one keeps the rest of itself. */
function clearBlocks(blocks: readonly PatternBlock[], trackId: string, spans: readonly { start: number; end: number }[] | null): PatternBlock[] {
  return blocks.flatMap((b) => {
    if (b.trackId !== trackId) return [b];
    if (!spans) return [];
    let left = [b];
    for (const s of spans) left = left.flatMap((x) => {
      const end = x.start + x.length;
      if (end <= s.start || x.start >= s.end) return [x];
      const before = x.start < s.start ? [{ ...x, length: s.start - x.start }] : [], after = end > s.end ? [{ ...x, id: `${x.id}+`.slice(-80), start: s.end, length: end - s.end, lead: (x.lead ?? 0) + s.end - x.start }] : [];
      return [...before, ...after];
    });
    return left;
  });
}

/** Put a part in place of what its track holds, in the whole song or in some sections. Nothing of another track is touched. */
function install(p: Project, role: Role, trackId: string, part: Part, only?: ReadonlySet<string>): Project {
  const mine = part.filter((x) => !only || only.has(x.place.id)), by = new Map(mine.map((x) => [x.place.id, x]));
  const sections = p.sections.map((s): Section => {
    if (only && !only.has(s.id)) return s;
    const notes = by.get(s.id)?.notes ?? [], had = s.notes[trackId];
    if (!notes.length && !had) return s;
    const { [trackId]: _old, ...others } = s.notes, sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch).slice(0, LIMITS.notesPerPart);
    return { ...s, notes: notes.length ? { ...others, [trackId]: sorted.map((n, i) => ({ id: `${role.slice(0, 3)}${i}`, ...n })) } : others };
  });
  const kept = clearBlocks(p.blocks, trackId, only ? mine.flatMap((x) => x.place.starts.map((start) => ({ start, end: start + x.place.ticks }))) : null);
  const had = new Set(p.blocks.filter((b) => b.trackId === trackId).map((b) => b.patternId)), used = new Set(kept.map((b) => b.patternId));
  const patterns = p.patterns.filter((x) => used.has(x.id) || !had.has(x.id)), stayed = patterns.length, blocks = [...kept], ids = new Set(blocks.map((b) => b.id)), swing = p.playback.swing, loose = STYLE[p.recipe?.settings.style ?? 'trap'].loose;
  const bare = ({ id: _i, name: _n, ...rest }: Pattern) => JSON.stringify(rest), mineBy = new Map(patterns.filter((q) => q.id.startsWith(`${trackId}-`)).map((q) => [bare(q), q]));
  for (const { place, bars } of mine) if (bars) {
    const steps = place.bar / S, name = p.sections.find((s) => s.id === place.id)?.name ?? '';
    for (const [k, x] of patternsOf(bars, steps).entries()) {
      const notes = [...new Set(x.round.flat().map((s) => s.note))].sort((a, b) => a - b);
      const body = { steps: steps * x.round.length, swing, humanize: role === 'drums' ? loose : loose / 2, lanes: notes.map((note) => ({ note, steps: x.round.flatMap((bar, i) => bar.filter((s) => s.note === note).map(({ note: _n, at, ...s }) => ({ at: at + i * steps, ...s }))) })) };
      const text = JSON.stringify(body);
      let found = mineBy.get(text);
      // Far beyond what a song needs, but a song that lasts a quarter of an hour must not lose its drums.
      if (!found && patterns.length >= DAW_LIMITS.patterns) found = patterns.findLast((q) => q.steps === body.steps && q.id.startsWith(`${trackId}-`));
      if (!found) {
        let id = `${trackId}-${sub(text).toString(36)}`;
        while (patterns.some((q) => q.id === id)) id += 'x';
        patterns.push(found = { id, name: `${ROLE_LABEL[role]} ${name}${k ? ` ${k + 1}` : ''}`.slice(0, 40), ...body });
      }
      mineBy.set(text, found);
      for (const [pass, start] of place.starts.entries()) {
        let id = `${trackId}-${place.id}-${pass}-${k}`.slice(0, 78);
        while (ids.has(id)) id = `${id}x`.slice(-80);
        ids.add(id);
        blocks.push({ id, trackId, patternId: found.id, start: start + x.at * place.bar, length: Math.min(x.bars * place.bar, place.ticks - x.at * place.bar) });
      }
    }
  }
  // What is new goes where the old was, so that the patterns of the song keep their order in the list.
  const inPlace = <T extends { id: string }>(was: readonly T[], list: T[], keep: number): T[] => {
    const stay = new Set(list.slice(0, keep).map((x) => x.id)), first = was.findIndex((x) => !stay.has(x.id)), at = first < 0 ? keep : first;
    return [...list.slice(0, at), ...list.slice(keep), ...list.slice(at, keep)];
  };
  const { [trackId]: _frozen, ...freezes } = p.freezes;
  return { ...p, sections, blocks: inPlace(p.blocks, blocks, kept.length), patterns: inPlace(p.patterns, patterns, stayed), freezes };
}

// ---------- whether a hand was there ----------

/** What a track plays in each section, as short marks. Ids, names and the place of the section in the song do not count. */
function marksOf(p: Project, trackId: string): Map<string, string> {
  const { segments } = layoutSong(p), patterns = new Map(p.patterns.map((x) => [x.id, x]));
  return new Map(p.sections.map((s) => {
    const seg = segments.find((g) => g.sectionId === s.id), from = seg?.start ?? 0, to = from + (seg?.length ?? 0);
    const notes = (s.notes[trackId] ?? []).map((n) => [n.start, n.pitch, n.dur, n.vel]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const blocks = p.blocks.filter((b) => b.trackId === trackId && b.start < to && b.start + b.length > from).sort((a, b) => a.start - b.start).map((b) => { const x = patterns.get(b.patternId); return [b.start - from, b.length, b.lead ?? 0, x?.steps, x?.grid ?? 0, x?.lanes]; });
    return [s.id, notes.length || blocks.length ? sub(JSON.stringify([notes, blocks])).toString(36) : '0'];
  }));
}
const markOf = (p: Project, trackId: string) => [...marksOf(p, trackId)].map(([id, m]) => `${id}:${m}`).join(';');
const readMark = (mark: string) => new Map(mark.split(';').filter(Boolean).map((x) => { const at = x.lastIndexOf(':'); return [x.slice(0, at), x.slice(at + 1)] as const; }));

/**
 * Whether the notes or steps of a part were changed by hand since they were generated, so that the user can be
 * asked before they are written over. Moving, renaming, copying and deleting whole sections does not count.
 * False when the song has no such part.
 */
export function wasEdited(p: Project, role: Role): boolean {
  const part = p.recipe?.parts.find((x) => x.role === role);
  if (!part || !p.tracks.some((t) => t.id === part.trackId)) return false;
  const was = readMark(part.mark), known = new Set(was.values());
  for (const [id, m] of marksOf(p, part.trackId)) if (was.has(id) ? was.get(id) !== m : m !== '0' && !known.has(m)) return true;
  return false;
}

// ---------- a whole song ----------

const NAMES: Record<SectionKind, string> = { intro: 'Intro', verse: 'Verse', pre: 'Pre-chorus', hook: 'Hook', bridge: 'Bridge', build: 'Build', drop: 'Drop', breakdown: 'Breakdown', outro: 'Outro' };
const TINT: Record<SectionKind, number> = { intro: 0, verse: 1, pre: 2, hook: 3, bridge: 5, build: 2, drop: 3, breakdown: 6, outro: 7 };
const FEEL: Record<GenMood, MoodId> = { dark: 'dark', melancholic: 'sad', chill: 'chill', dreamy: 'dreamy', romantic: 'bittersweet', uplifting: 'uplifting', energetic: 'happy', aggressive: 'gritty', cinematic: 'tense', mysterious: 'dark' };
const TITLE: Record<GenMood, [string[], string[]]> = {
  dark: [['Night', 'Black', 'Hollow', 'Cold'], ['Signal', 'Water', 'Hours', 'Street']], melancholic: [['Grey', 'Last', 'Quiet', 'Empty'], ['Letters', 'Morning', 'Rooms', 'Rain']], chill: [['Slow', 'Window', 'Sunday', 'Soft'], ['Light', 'Seat', 'Tide', 'Smoke']],
  dreamy: [['Glass', 'Floating', 'Pale', 'Lunar'], ['Garden', 'Sleep', 'Skies', 'Halo']], romantic: [['Velvet', 'Candle', 'Close', 'Amber'], ['Hands', 'Evening', 'Words', 'Glow']], uplifting: [['Golden', 'Open', 'First', 'Bright'], ['Road', 'Summer', 'Step', 'Horizon']],
  energetic: [['Neon', 'Fast', 'Electric', 'High'], ['Run', 'Lights', 'Motion', 'Voltage']], aggressive: [['Iron', 'Red', 'Broken', 'Raw'], ['Teeth', 'Concrete', 'Engine', 'Wire']], cinematic: [['Distant', 'Rising', 'Fallen', 'Silent'], ['Empire', 'Coast', 'Giants', 'Tower']], mysterious: [['Hidden', 'Strange', 'Violet', 'Deep'], ['Door', 'Map', 'Fog', 'Circle']],
};

/** Swing as the song has it: there, a full triplet is a little more than a half. */
const TRIPLET = 40 / (S * 0.66);
const swingOf = (x: number) => Math.round(x * TRIPLET * 1000) / 1000;

/**
 * Write a whole song. The same settings and seed always give the same song, down to its ids and its date,
 * so give it to `asNewSong` before it is added to the library. Values outside their limits are corrected.
 */
export function generateSong(settings: GenSettings, seed: number): Project {
  const set = parseSettings(settings) ?? defaultsFor('trap'), own = Math.abs(Math.round(seed)) % 2147483647 || 1, style = STYLE[set.style];
  const plan = writeForm(set, own).slice(0, LIMITS.sections), chords = writeHarmony(plan, set, own), count = new Map<SectionKind, number>(), sections: Section[] = [], kinds: GenRecipe['sections'] = {};
  plan.forEach(({ kind, bars }, i) => {
    const nth = (count.get(kind) ?? 0) + 1, many = plan.filter((x) => x.kind === kind).length > 1, id = `s${i + 1}`;
    count.set(kind, nth); kinds[id] = kind;
    sections.push({ id, name: many ? `${NAMES[kind]} ${nth}` : NAMES[kind], chords: chords[i].map((c, k) => ({ id: `${id}c${k + 1}`, ...c })), repeat: 1, bars, colour: TINT[kind], notes: {} });
  });
  const roles = ROLES.filter((r) => set.roles.includes(r)), tracks = roles.map((r) => trackFor(r, set, own)), base = emptyProject(), swing = swingOf(set.swing), id = sub(own, JSON.stringify(set)).toString(36);
  const recipe: GenRecipe = { v: 2, seed: own, settings: set, parts: roles.map((role) => ({ role, trackId: `gen-${role}`, seed: sub(own, role), mark: '' })), sections: kinds };
  const song: Project = {
    ...base, id: `gen-${id}`, name: `${choose(TITLE[set.mood][0], own, 'name')} ${choose(TITLE[set.mood][1], own, 'name2')}`, createdAt: 1, updatedAt: 1,
    tonic: set.tonic, mode: set.mode, genre: style.genre, mood: FEEL[set.mood], complexity: set.complexity < 0.34 ? 'simple' : set.complexity < 0.67 ? 'standard' : 'rich', bpm: clampBpm(set.bpm), timeSig: COMMON_TIME,
    tracks, sections, activeSection: 0, playback: { ...playbackForGenre(style.genre), loop: false, humanize: true, swing }, performance: performanceOf(set, tracks.map((t, i) => ({ role: roles[i], id: t.id, patch: t.patch })), own), buses: busesFor(), strips: stripsFor(set, roles, own), master: { style: 'clean', volume: 0.85 }, recipe,
  };
  const ctx = contextOf(song, set, own, kinds);
  song.markers = ctx.places.map((x, i) => ({ id: `m${i + 1}`, tick: x.starts[0], name: sections[i].name }));
  song.automation = movesFor(ctx, roles);
  return stamped(writeParts(song, recipe.parts));
}

/** Give a generated song an id and a date of its own. Not repeatable, unlike the song. */
export const asNewSong = (p: Project): Project => { const now = Date.now(); return withPlayers({ ...p, id: uid() + uid(), createdAt: now, updatedAt: now }); };

const trackMap = (r: GenRecipe, p: Project) => Object.fromEntries(r.parts.filter((x) => p.tracks.some((t) => t.id === x.trackId)).map((x) => [x.role, x.trackId])) as Partial<Record<Role, string>>;

/** The settings of the recipe, with what the song itself says about tempo, key and swing. */
const current = (p: Project, r: GenRecipe): GenSettings => ({ ...r.settings, bpm: p.bpm, tonic: p.tonic, mode: p.mode, swing: Math.min(1, p.playback.swing / TRIPLET) });

/** The kind of the style that the song was made in. Another mood for one take does not change the band. */
const kindOf = (p: Project, changes: Partial<GenSettings>) => paletteFor('palette' in changes ? { ...p.recipe!.settings, palette: changes.palette } : p.recipe!.settings, p.recipe!.seed).id;

/** Write some parts one after the other, each with the ones before it in the song, and remember what was written. */
function writeParts(p: Project, parts: readonly GenRecipe['parts'][number][], changes: Partial<GenSettings> = {}, only?: ReadonlySet<string>): Project {
  let song = p;
  const set = { ...current(p, p.recipe!), ...changes, palette: kindOf(p, changes) };
  for (const role of ROLES) {
    const part = parts.find((x) => x.role === role);
    if (!part) continue;
    const ctx = contextOf(song, 'palette' in changes || !part.palette ? set : { ...set, palette: part.palette }, song.recipe!.seed, song.recipe!.sections);
    song = install(song, role, part.trackId, writePart(ctx, role, part.trackId, part.seed, trackMap(song.recipe!, song)), only);
  }
  const marks = new Map(parts.map((x) => [x.role, x]));
  return { ...song, recipe: { ...song.recipe!, parts: song.recipe!.parts.map((x) => {
    const now = marks.get(x.role);
    if (!now) return x;
    if (!only) return { ...now, mark: markOf(song, x.trackId) };
    // Only the sections that were written anew are as the generator left them. Edits elsewhere stay known as edits.
    const was = readMark(x.mark), is = marksOf(song, x.trackId);
    for (const id of only) was.set(id, is.get(id) ?? '0');
    return { ...x, mark: [...was].map(([id, m]) => `${id}:${m}`).join(';') };
  }) } };
}

// ---------- writing something anew ----------

export type Regenerated = { ok: true; project: Project } | { ok: false; reason: string };
const no = (reason: string): Regenerated => ({ ok: false, reason });
const NOT_MADE = 'This song was not made by the song generator, so there is nothing to write anew.';

/** Why a part cannot be written anew, or null when it can. */
function refusal(p: Project, role: Role): string | null {
  if (!p.recipe) return NOT_MADE;
  const part = p.recipe.parts.find((x) => x.role === role), label = ROLE_LABEL[role].toLowerCase();
  if (!part) return `The song was generated without this part: ${label}.`;
  const track = p.tracks.find((t) => t.id === part.trackId);
  if (!track) return `The track of this part is no longer in the song: ${label}.`;
  if (track.kind === 'audio') return 'The track of this part holds recordings now.';
  return p.sections.length ? null : 'The song has no sections.';
}

/**
 * Write one part anew, over the chords and sections the song has now. Every other track, its mixer strip and
 * its patterns stay as they are, and so does the strip of this one. Without a seed the next one is used, so
 * asking again gives something else. `changes` holds for this time only, apart from a sound, which is put on
 * the track. Ask `wasEdited` first: work that was done by hand on the part is replaced.
 */
export function regeneratePart(p: Project, role: Role, seed?: number, changes: Partial<GenSettings> = {}): Regenerated {
  const why = refusal(p, role);
  if (why) return no(why);
  const recipe = p.recipe!, part = recipe.parts.find((x) => x.role === role)!, next = seed === undefined ? sub(part.seed, 'next') : Math.abs(Math.round(seed)) % 2147483647;
  const asked = { ...recipe.settings.sounds, ...changes.sounds }, kind = 'palette' in changes || !part.palette ? kindOf(p, changes) : part.palette;
  // Another kind of the style brings its own instrument, once. What the user puts on the track after that stays.
  const moved = 'palette' in changes && !asked[role] && kind !== (part.palette ?? kindOf(p, {}));
  // Asked for without a name: the sound that fits the style, as it was when the song was written.
  const fits = moved || (!!changes.sounds && role in changes.sounds && !changes.sounds[role]);
  if (fits) delete asked[role];
  const merged = parseSettings({ ...current(p, recipe), ...changes, palette: kind, sounds: asked })!, sound = fits ? soundFor(role, merged, recipe.seed) : changes.sounds?.[role], good = sound !== undefined && canPlay(role, sound);
  const patch = good ? patchFor(role, sound, merged) : p.tracks.find((t) => t.id === part.trackId)?.patch;
  // Another instrument needs another player. A looser or tighter groove changes only how freely this one plays.
  const player = playerOf(role, patch, merged), had = p.performance?.channels[part.trackId], regroove = changes.groove !== undefined && changes.groove !== (part.groove ?? recipe.settings.groove);
  const { human: _, ...rest } = had?.params ?? {}, human = player.params?.human, params = human === undefined ? rest : { ...rest, human };
  const { params: __, ...style } = had ?? {}, loosened = { ...style, ...(Object.keys(params).length ? { params } : {}) };
  const played: Project = p.performance && (good || regroove) ? { ...p, performance: { ...p.performance, channels: { ...p.performance.channels, [part.trackId]: good ? player : loosened } } } : p;
  const song: Project = good ? { ...played, tracks: p.tracks.map((t) => (t.id === part.trackId ? { ...t, patch: patchFor(role, sound, merged), kind: patchFor(role, sound, merged).type === 'pads' ? 'drum' : 'instrument' } : t)), recipe: { ...recipe, settings: { ...recipe.settings, sounds: fits ? asked : { ...asked, [role]: sound } } } } : played;
  // The part was asked for now, even if it was not among the settings.
  return { ok: true, project: stamped(writeParts(song, [{ ...part, seed: next, ...(regroove ? { groove: changes.groove } : {}), ...(moved ? { palette: kind } : {}) }], { ...merged, roles: merged.roles.includes(role) ? merged.roles : [...merged.roles, role] })) };
}

/**
 * Write one section anew: every generated part in it, or only the given ones. The rest of the song stays as
 * it is, and so do the chords. Parts whose track was deleted are left out. `changes` only count for this take.
 */
export function regenerateSection(p: Project, sectionId: string, seed?: number, roles: readonly Role[] = ROLES, changes: Partial<Omit<GenSettings, 'sounds'>> = {}): Regenerated {
  if (!p.recipe) return no(NOT_MADE);
  if (!p.sections.some((s) => s.id === sectionId)) return no('This section is no longer in the song.');
  const parts = p.recipe.parts.filter((x) => roles.includes(x.role) && !refusal(p, x.role));
  if (!parts.length) return no('None of the generated parts is left in the song.');
  const marks = JSON.stringify(parts.map((x) => readMark(x.mark).get(sectionId) ?? '')), from = seed ?? sub(marks, sectionId, 'next');
  return { ok: true, project: stamped(writeParts(p, parts.map((x) => ({ ...x, seed: sub(from, x.role, sectionId) })), changes, new Set([sectionId]))) };
}


/** Parts that are made of the chords. The drums are not. */
const ON_CHORDS: readonly Role[] = ['bass', 'chords', 'pad', 'lead', 'counter', 'arp', 'texture'];
/** The generated parts that a new progression would write over, and that were changed by hand. */
export const editedOnChords = (p: Project): Role[] => ON_CHORDS.filter((r) => wasEdited(p, r));

/**
 * Another chord progression for the whole song or for one section, and the same parts written over it. Each part
 * keeps the choices it was made with, so the song stays itself. Drums, tracks that were not generated, sounds and
 * the mixer stay as they are.
 */
export function regenerateChords(p: Project, seed?: number, only?: string, changes: Partial<Omit<GenSettings, 'sounds'>> = {}): Regenerated {
  if (!p.recipe) return no(NOT_MADE);
  // Sections with a key or a metre of their own were made by the user.
  const mine = p.sections.filter((s) => p.recipe!.sections[s.id] && !s.key && !s.timeSig), todo = new Set(mine.filter((s) => only === undefined || s.id === only).map((s) => s.id));
  if (p.timeSig.num !== 4 || p.timeSig.den !== 4) return no('New chords are written in 4/4 only.');
  if (!todo.size) return no(only === undefined ? 'None of the generated sections is left in the song.' : 'This section was not generated, or has a key or a metre of its own.');
  const set = { ...current(p, p.recipe), ...changes }, same = (q: readonly Section[]) => q.map((s) => s.chords.map((c) => `${c.root}${c.quality}${c.beats}`).join()).join(';'), was = same(p.sections);
  let from = seed ?? sub(was, 'chords'), sections = p.sections;
  for (let i = 0; i < 12; i++, from = sub(from, 'next')) {
    const plan = mine.map((s) => ({ kind: p.recipe!.sections[s.id], bars: Math.ceil(sectionTicks(s, p.timeSig) / barTicks(p.timeSig)) })), loops = new Map(writeHarmony(plan, set, from).map((c, k) => [mine[k].id, c]));
    sections = p.sections.map((s) => (todo.has(s.id) ? { ...s, chords: loops.get(s.id)!.map((c, k) => ({ id: `${s.id}c${k + 1}`.slice(-80), ...c })) } : s));
    if (same(sections) !== was) break;
  }
  const parts = p.recipe.parts.filter((x) => ON_CHORDS.includes(x.role) && !refusal(p, x.role));
  return { ok: true, project: stamped(writeParts(resized(p, { ...p, sections }), parts, changes, only === undefined ? undefined : todo)) };
}

/** Seeds from `seed` on until a take has other notes than the song has now. Few rules leave room for only a few takes. */
export function anotherTake(p: Project, seed: number, write: (seed: number) => Regenerated): Regenerated & { same?: boolean } {
  const notes = (q: Project) => JSON.stringify([q.sections.map((s) => s.notes), q.patterns, q.blocks]), was = notes(p);
  let r = write(seed);
  for (let i = 0, next = seed; i < 12 && r.ok && notes(r.project) === was; i++) { next = sub(next, 'next'); r = write(next); }
  return r.ok && notes(r.project) === was ? { ...r, same: true } : r;
}
