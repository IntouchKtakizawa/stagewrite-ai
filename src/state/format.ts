// Which format a song is saved in. A song only gets the number of a newer format when it holds something
// that an older StageWrite would lose, so most songs go on opening in version 4, and a copy without the
// new parts can be made for the rest.
import { infoOf } from '../audio/library/catalogue';
import { isHit, synthesisedFor } from '../audio/instruments/hits';
import { KITS, kitPatch } from '../audio/instruments/kits';
import type { InstrumentId } from '../audio/presets';
import type { TimeSignature } from '../music/timing';
import { BLEND, SWITCH, type AudioClip, type AutomationLane, type DawState, type Pattern } from './daw';
import { hasTouch } from './performance';
import type { Project, Section, Track } from './schema';

/** The newest format. */
export const FORMAT = 6;
/** Songs without a performance are still written so that version 5 opens them. */
export const MIDDLE_FORMAT = 5;
/** The oldest one that is still written. */
export const OLD_FORMAT = 4;

type Song = Pick<Project, 'tracks' | 'sections' | 'timeSig' | 'playback' | 'performance'> & Omit<DawState, 'buses' | 'markers' | 'master' | 'freezes'>;

/** Effects and synth sounds that version 4 does not have. It passes the sound by, or plays a plain synth instead. */
export const NEW_EFFECTS: ReadonlySet<string> = new Set(['graphiceq', 'dynamiceq', 'denoise', 'vocoder', 'shifter', 'tapedelay']);
export const NEW_SOUNDS: ReadonlySet<string> = new Set([
  'bass-boom-deep', 'bass-boom-short', 'bass-boom-bright', 'bass-boom-slide', 'fx-faller', 'fx-impact', 'fx-drop', 'fx-sweep', 'fx-siren', 'fx-sonar', 'fx-surf', 'fx-static',
  'perc-taiko', 'perc-hand-drum', 'perc-temple', 'perc-pipe',
  'bass-dust', 'bass-boom-clean', 'bass-boom-punch', 'bass-boom-knock', 'bass-boom-fuzz', 'bass-boom-tear', 'bass-boom-hold', 'bass-boom-stub', 'bass-boom-warm', 'bass-sub-octave', 'bass-sub-short',
  'bass-deep', 'bass-rumble', 'bass-hard', 'bass-neon', 'bass-silk', 'gtr-dust', 'piano-dust', 'piano-night', 'piano-dance', 'ep-dust', 'ep-silk', 'ep-velvet', 'chords-future',
  'chords-future-soft', 'chords-deep', 'chords-neon', 'strings-marcato', 'strings-dust', 'strings-night', 'brass-neon', 'brass-dust', 'brass-menace', 'flute-dust', 'choir-stab', 'choir-night', 'voice-cut',
  'bell-dust', 'bell-night', 'bell-haunt', 'bell-tiny', 'bell-neon', 'lead-buzz', 'lead-neon', 'lead-silk', 'lead-gloss', 'lead-future', 'lead-growl', 'lead-acid', 'pad-night', 'pad-neon', 'pad-silk',
  'pad-dust', 'pad-haze', 'pad-gloss', 'pluck-night', 'pluck-drill', 'pluck-future', 'pluck-click', 'arp-neon', 'arp-crystal', 'arp-dark', 'arp-dust', 'arp-silk', 'stab-minor', 'stab-hard', 'stab-orchestra',
  'fx-riser-noise', 'fx-riser-pulse', 'fx-fall-noise', 'fx-tape-stop', 'fx-swell', 'fx-hit-hard', 'fx-hit-far', 'fx-hiss', 'fx-room', 'fx-rain', 'fx-glitch',
]);
/** Kits that version 4 does not have, each with one of its kits that is nearest. A drum it does not know would be silent there. */
export const NEW_KITS: Readonly<Record<string, string>> = { drill: 'trap', hardtrap: 'trap', boombap: 'dusty', lofi: 'dusty', rnb: 'deepboom', deephouse: 'house', hardtechno: 'techno', synthwave: 'gated', glitch: 'electro', festival: 'house', motion: 'rock' };
/** For drums that not every kit of version 4 has: a piece of one that does. */
const SPARE: Readonly<Record<string, string>> = {
  tomM: 'studio-tomM', tamb: 'studio-tamb', cowbell: 'studio-cowbell', shaker: 'hands-shaker', triM: 'hands-triM', snare3: 'rock-snare2', clap2: 'rock-clap', rim2: 'rock-rim', hat2: 'rock-pedal', snap: 'trap-rim', perc: 'hands-congaM', perc2: 'hands-woodL',
  crackle: 'hands-cabasa', hiss: 'hands-shaker', riser: 'orchestra-crash2', swell: 'orchestra-crash2', sweep: 'orchestra-crash2', fall: 'orchestra-crash', impact: 'orchestra-kick', boom: 'orchestra-kick2', rain: 'hands-shaker', wind: 'orchestra-crash2', stutter: 'orchestra-snare2',
};
/** The sound that version 4 plays for a drum it does not have. Every other sound stays what it is. */
export function drumForVersion4(sound: string): string {
  const [, kit, piece] = /^drum:([a-z]+)-(\w+)$/.exec(sound) ?? [];
  return kit && Object.hasOwn(NEW_KITS, kit) ? `drum:${SPARE[piece] ?? `${NEW_KITS[kit]}-${piece}`}` : sound;
}
const newDrum = (t: Track) => (t.patch?.type === 'pads' ? t.patch.pads.some((p) => drumForVersion4(p.sound) !== p.sound) : t.patch?.type === 'sampler' && drumForVersion4(t.patch.sound) !== t.patch.sound);
function oldDrums(t: Track): Track {
  if (!newDrum(t)) return t;
  const { patch } = t;
  return { ...t, patch: patch?.type === 'pads' ? { ...patch, pads: patch.pads.map((p) => ({ ...p, sound: drumForVersion4(p.sound) })) } : patch?.type === 'sampler' ? { ...patch, sound: drumForVersion4(patch.sound) } : patch };
}

/** Instruments recorded note by note, with the built-in one that a copy for version 4 plays instead. */
const likeOf = (set: string) => { const like = infoOf(set)?.like; return like === 'drums' ? undefined : like; };
/** The kit of version 4 that is nearest to recorded drums. Every other set gets the plain one. */
const KIT_LIKE: Readonly<Record<string, string>> = { 'kit-brush': 'brushes', percussion: 'hands' };
export const STAND_INS: Readonly<Record<string, InstrumentId>> = { 'recorded-epiano': 'epiano', 'recorded-guitar': 'guitar-clean' };

/** A compressor that listens only to the low end of what moves it. */
const lowKey = (s: { inserts: Song['strips'][string]['inserts'] }) => s.inserts.some((i) => i.type === 'compressor' && (i.params.highcut ?? 20000) < 20000);
/** Lines that version 4 keeps and does not follow. */
const newLine = (l: AutomationLane) => l.target === 'mute' || l.target.startsWith('inst:') || (l.target.startsWith('fx:') && (l.target.endsWith(`:${BLEND}`) || l.target.endsWith(`:${SWITCH}`)));
const newSound = (t: Track) => t.patch?.type === 'synth' && NEW_SOUNDS.has(t.patch.preset);
/** Version 4 knows no recorded instruments or drums. It would be silent, and would refuse to export the song. */
const newRecording = (t: Track) => t.patch?.type === 'samples' || (t.patch?.type === 'pads' && t.patch.pads.some((x) => isHit(x.sound)));
/** The sound of a track as near as version 4 comes to it. */
const plainSound = (t: Track): Partial<Track> => {
  const { patch } = t;
  if (patch?.type === 'pads') return newRecording(t) ? { patch: { ...patch, pads: patch.pads.map((x) => ({ ...x, sound: synthesisedFor(x.sound) })) } } : {};
  if (patch?.type === 'samples' && infoOf(patch.set)?.like === 'drums') return { kind: 'drum', patch: kitPatch(KITS.find((k) => k.id === (KIT_LIKE[patch.set] ?? 'studio'))!) };
  return patch?.type === 'samples' ? { patch: null, instrument: STAND_INS[patch.set] ?? likeOf(patch.set) ?? t.instrument } : patch?.type === 'zones' || newSound(t) ? { patch: null } : {};
};
const newInTrack = (t: Track) => !!t.arp || t.bend !== undefined || t.patch?.type === 'zones' || newSound(t) || newDrum(t) || newRecording(t);
const newInSection = (s: Section) => !!(s.key || s.drums || s.controls || s.colour !== undefined || s.timeSig?.groups);
/** Notes to the editor, and ways of stretching and levels that version 4 does not know. */
const shapedNew = (c: AudioClip) => !!c.hits || !!c.character || c.formants !== undefined || !!c.dips;
const comped = (c: AudioClip) => !!c.takes && c.take !== undefined;
const movedSteps = (x: Pattern) => x.lanes.some((l) => l.swing !== undefined || l.steps.some((s) => !!s.shift || !!s.pitch || !!s.pan));
const plainTs = ({ groups: _g, ...ts }: TimeSignature): TimeSignature => ts;

/** Recorded instruments that version 5 has. It is silent for any other. */
const SETS_OF_5: ReadonlySet<string> = new Set(['recorded-epiano', 'recorded-guitar']);
/** Version 5 would play it with other sounds, or lose how it is played. */
const since6 = (p: Song) => !!p.performance || p.tracks.some((t) => t.patch?.type === 'samples' && !SETS_OF_5.has(t.patch.set)) || p.sections.some((s) => Object.values(s.notes).some((l) => l.some(hasTouch)));

/** What in a song version 4 would lose, in words for the user. */
export function newerParts(p: Song): string[] {
  const out: string[] = [], add = (is: boolean, what: string) => { if (is) out.push(what); };
  add(since6(p), 'how the song is performed, and the instruments recorded for version 6');
  add(p.band.length < 3, 'deleted chords, bass or drums, which come back muted');
  add(p.order.length > 0, 'the order of the channels');
  add(Object.keys(p.looks).length > 0 || p.stacks.length > 0, 'folders, icons and hidden tracks');
  add(!!p.memo, 'project notes');
  add(!!p.recipe, 'how the song was generated, which is needed to write one part anew');
  add(!!p.playback.pan, 'the pan of chords, bass and drums');
  add(p.tempo.some((t) => t.glide), 'gradual tempo changes');
  add(Object.values(p.strips).some((s) => !!s.trim || !!s.invert), 'input level and polarity of channels');
  add(Object.values(p.strips).some((s) => !!s.macros?.length), 'macro knobs');
  add(Object.values(p.strips).some((s) => s.inserts.some((i) => NEW_EFFECTS.has(i.type))), 'effects that are new in version 5');
  add(Object.values(p.strips).some(lowKey), 'compressors that follow only the kick of a kit, which then follow all of it');
  add(Object.values(p.strips).some((s) => s.inserts.some((i) => i.mix !== undefined)), 'effects blended with their own input, which are then heard in full');
  add(p.automation.some(newLine), 'automation of instruments, of mute, and of the blend and the switch of effects');
  add(p.automation.some((l) => l.points.some((q) => q.curve === 'slow' || q.curve === 'fast')), 'bent automation curves');
  add(p.patterns.some((x) => !!x.grid || x.lanes.some((l) => l.steps.some((s) => !!s.roll))), 'rolls and triplets in drum patterns');
  add(p.patterns.some(movedSteps), 'timing, pitch and pan of single drum steps');
  add(p.blocks.some((b) => !!b.lead), 'drum blocks that begin in the middle of their pattern');
  add(p.tracks.some((t) => !!t.arp), 'arpeggiators');
  add(p.tracks.some((t) => t.patch?.type === 'zones'), 'instruments made of several recordings, which play a plain sound instead');
  add(p.tracks.some(newSound), 'instruments that are new in version 5, which play a plain sound instead');
  add(p.tracks.some(newDrum), 'drums that are new in version 5, which are played by a kit that is like them instead');
  add(p.tracks.some(newRecording), 'recorded instruments and drums, which play a synthesised or an older sound instead');
  add(!!p.timeSig.groups || p.sections.some((s) => !!s.timeSig?.groups), 'how the beats of a bar are grouped');
  add(p.sections.some((s) => !!s.key), 'key changes');
  add(p.sections.some((s) => !!s.drums), 'beats of single sections');
  add(p.sections.some((s) => !!s.controls), 'pedal, wheel and pitch bend');
  add(p.tracks.some((t) => t.bend !== undefined), 'how far pitch bend goes');
  add(p.sections.some((s) => s.colour !== undefined), 'colours of sections');
  add(p.clips.some(comped), 'recordings put together from parts of several takes');
  add(p.clips.some((c) => !!c.hits), 'hits that were marked in recordings');
  add(p.clips.some((c) => !!c.character), 'recordings stretched as drums or as a voice, which sound a little different');
  add(p.clips.some((c) => c.formants !== undefined), 'kept or moved formants of recordings');
  add(p.clips.some((c) => !!c.dips), 'breaths that were turned down');
  return out;
}

/** The number a song is saved with. Runs after every edit, so it stops at the first thing it finds. */
export function formatOf(p: Song): number {
  const newer = p.band.length < 3 || !!p.timeSig.groups || p.order.length > 0 || p.stacks.length > 0 || !!p.memo || !!p.recipe || !!p.playback.pan || p.tracks.some(newInTrack) || p.sections.some(newInSection)
    || p.blocks.some((b) => !!b.lead) || Object.keys(p.looks).length > 0 || p.tempo.some((t) => t.glide) || Object.values(p.strips).some((s) => !!s.trim || !!s.invert || !!s.macros?.length || lowKey(s) || s.inserts.some((i) => i.mix !== undefined || NEW_EFFECTS.has(i.type)))
    || p.automation.some((l) => newLine(l) || l.points.some((q) => q.curve === 'slow' || q.curve === 'fast')) || p.patterns.some((x) => !!x.grid || x.lanes.some((l) => l.steps.some((s) => !!s.roll)) || movedSteps(x)) || p.clips.some((c) => comped(c) || shapedNew(c));
  return since6(p) ? FORMAT : newer ? MIDDLE_FORMAT : OLD_FORMAT;
}
/** The same song with the right number on it. The same object when it was right already. */
export const stamped = <T extends Project>(p: T): T => { const v = formatOf(p); return p.schemaVersion === v ? p : { ...p, schemaVersion: v }; };

/**
 * A copy that version 4 opens. What it has no place for is left out, and channels of the band that were
 * deleted come back muted, because version 4 always has them.
 */
export function forVersion4({ gone: _taken, recipe: _how, performance: _played, ...p }: Project): Project {
  const { pan: _pan, ...playback } = p.playback, muted = { ...playback.mute };
  for (const c of ['chords', 'bass', 'drums'] as const) if (!p.band.includes(c)) muted[c] = true;
  const gone = Object.values(p.strips).flatMap((s) => s.inserts.filter((i) => NEW_EFFECTS.has(i.type)).map((i) => `fx:${i.id}:`));
  return {
    ...p, schemaVersion: OLD_FORMAT, timeSig: plainTs(p.timeSig), band: ['chords', 'bass', 'drums'], order: [], looks: {}, stacks: [], memo: '',
    playback: { ...playback, mute: muted },
    tempo: p.tempo.map(({ glide: _g, ...t }) => t),
    strips: Object.fromEntries(Object.entries(p.strips).map(([k, { trim: _t, invert: _i, macros: _m, ...s }]) => [k, s.inserts.some((i) => i.mix !== undefined || NEW_EFFECTS.has(i.type)) || lowKey(s) ? { ...s, inserts: s.inserts.filter((i) => !NEW_EFFECTS.has(i.type)).map(({ mix: _mix, ...i }) => (i.type === 'compressor' ? { ...i, params: { ...i.params, highcut: 20000 } } : i)) } : s])),
    automation: p.automation.filter((l) => !newLine(l) && !gone.some((g) => l.target.startsWith(g))).map((l) => ({ ...l, points: l.points.map((q) => (q.curve === 'slow' || q.curve === 'fast' ? { ...q, curve: 'linear' as const } : q)) })),
    patterns: p.patterns.filter((x) => !x.grid).map((x) => ({ ...x, lanes: x.lanes.map((l) => ({ note: l.note, steps: l.steps.map(({ at, vel, prob }) => ({ at, vel, prob })) })) })),
    blocks: p.blocks.filter((b) => !p.patterns.find((x) => x.id === b.patternId)?.grid).map(({ lead: _l, ...b }) => b),
    tracks: p.tracks.map(({ arp: _a, bend: _b, ...t }) => oldDrums({ ...t, ...plainSound(t) })),
    // The parts go on sounding as they are. The takes they came from stay with them, muted.
    clips: p.clips.map(({ take: _t, piece: _p, hits: _h, character: _c, formants: _f, dips: _d, ...c }) => c),
    sections: p.sections.map(({ key: _k, drums: _d, controls: _c, colour: _h, ...s }) => ({ ...s, ...(s.timeSig ? { timeSig: plainTs(s.timeSig) } : {}), ...(Object.values(s.notes).some((l) => l.some(hasTouch)) ? { notes: Object.fromEntries(Object.entries(s.notes).map(([id, l]) => [id, l.map(({ art: _art, string: _s, stroke: _st, human: _hu, ...n }) => n)])) } : {}) })),
  };
}
