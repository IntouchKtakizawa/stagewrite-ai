// How much of the studio is shown. A level hides controls, never music: it belongs to this browser,
// is not part of a song, and changing it changes nothing that is heard, stored or undone.
import type { EditorId } from './studio';

export type Level = 'simple' | 'studio' | 'advanced';
export const LEVELS: readonly { id: Level; label: string; about: string }[] = [
  { id: 'simple', label: 'Simple', about: 'A few controls: chords, a beat, notes, words and recording' },
  { id: 'studio', label: 'Studio', about: 'Adds the mixer, single effects, the score, the sampler and markers' },
  { id: 'advanced', label: 'Advanced', about: 'Everything, with buses, mastering, tempo changes and two editors side by side' },
];
export const levelName = (level: Level) => LEVELS.find((l) => l.id === level)!.label;
const rank = (level: Level) => LEVELS.findIndex((l) => l.id === level);
/** Whether what belongs to `needed` is shown at `level`. */
export const shows = (level: Level, needed: Level) => rank(level) >= rank(needed);

/** Every editor, in the order of its tab. The place in this list is its key at every level, 1 to 9. The ones after that have none. */
export const EDITORS: readonly { id: EditorId; label: string; /** Its name in menus, where the tab's is not enough. */ command?: string; level: Level }[] = [
  { id: 'chords', label: 'Chords', level: 'simple' },
  { id: 'piano', label: 'Piano roll', level: 'simple' },
  { id: 'score', label: 'Score', level: 'studio' },
  { id: 'drums', label: 'Drums', level: 'simple' },
  { id: 'mixer', label: 'Mixer', level: 'studio' },
  { id: 'lyrics', label: 'Lyrics', level: 'simple' },
  { id: 'audio', label: 'Audio', level: 'simple' },
  { id: 'sampler', label: 'Sampler', level: 'studio' },
  { id: 'play', label: 'Play', command: 'Play by hand', level: 'simple' },
  { id: 'master', label: 'Mastering', level: 'advanced' },
  { id: 'generate', label: 'Generator', command: 'Beat generator', level: 'simple' },
];
/** The button at the bottom of a phone that leads to an editor. */
export const groupOf = (id: EditorId) => (id === 'drums' || id === 'mixer' || id === 'sampler' || id === 'master' ? 'band' : 'write');
export const editorOf = (id: EditorId) => EDITORS.find((e) => e.id === id)!;

/** The lowest level at which a command has its control on the screen. Those that are not here are at every level. */
const COMMANDS: Readonly<Record<string, Level>> = {
  ...Object.fromEntries(EDITORS.map((e) => [`view.${e.id}`, e.level])),
  'play.section': 'studio', 'play.humanize': 'studio',
  'song.marker': 'studio', 'marks.next': 'studio', 'marks.previous': 'studio',
  'view.automation': 'studio', 'view.follow': 'studio', 'roll.follow': 'studio', 'view.velocity': 'studio',
  'clip.sliplater': 'studio', 'clip.slipearlier': 'studio', 'region.earlier': 'studio', 'region.later': 'studio', 'region.pasteplace': 'studio', 'region.after': 'studio', 'region.range': 'studio',
  'time.cut': 'studio', 'time.insert': 'studio',
  'notes.arp': 'studio', 'notes.chords': 'studio', 'notes.looseTime': 'studio', 'notes.looseVelocity': 'studio', 'notes.scaleUp': 'studio', 'notes.scaleDown': 'studio',
  'perform.quantise': 'studio', 'perform.learn': 'advanced',
  'song.tempo': 'advanced', 'view.tall': 'advanced', 'view.side': 'advanced',
  'find.effects': 'studio', 'find.slice': 'studio', 'find.print': 'studio', 'find.meters': 'studio',
  'find.bus': 'advanced', 'find.patch': 'advanced', 'find.plugins': 'advanced', 'song.freeze': 'advanced', 'song.bounce': 'advanced',
};
export const levelOfCommand = (id: string): Level => COMMANDS[id] ?? 'simple';

/** Other words people look for, by command. */
export const WORDS: Readonly<Record<string, string>> = {
  'region.cut': 'clip', 'region.copy': 'clip', 'region.paste': 'clip', 'region.duplicate': 'clip', 'region.delete': 'clip', 'region.all': 'clip',
  'clip.split': 'clip region slice', 'clip.join': 'clip region merge glue', 'clip.reverse': 'clip region', 'clip.normalise': 'clip region',
  'file.new': 'create start', 'file.empty': 'blank clear project', 'file.template': 'genre style example demo', 'file.projects': 'project songs library recent folder', 'file.import': 'midi audio wav mp3 load upload backup restore package',
  'file.export': 'share link save download bounce mixdown render wav mp3 midi stems package backup print pdf', 'file.sheet': 'lyrics lead sheet pdf paper', 'file.history': 'backup restore older version save', 'file.settings': 'preferences options storage theme language backup',
  'song.section': 'verse chorus bridge part pattern', 'song.track': 'instrument channel', 'song.up': 'key higher pitch', 'song.down': 'key lower pitch', 'song.compose': 'generate write melody bassline drums ideas', 'song.tempo': 'bpm speed ritardando', 'song.marker': 'cue locator',
  'play.record': 'audio midi take vocal voice sing', 'play.input': 'microphone mic latency monitor device', 'play.loop': 'cycle repeat', 'play.metronome': 'click', 'play.countin': 'pre-roll click', 'play.humanize': 'groove feel swing', 'play.section': 'pattern solo loop',
  'view.piano': 'midi notes editor quantise velocity', 'view.score': 'sheet music notation print', 'view.drums': 'beat pattern sequencer pads kit step', 'view.mixer': 'mix volume pan balance fader bus send master group strip', 'view.lyrics': 'words text', 'view.audio': 'wave recording trim fade stretch warp slice pitch', 'view.sampler': 'slice chop sample pad',
  'view.automation': 'envelope line curve write touch latch', 'view.inspector': 'details properties panel', 'view.browser': 'browser library loops presets samples plugins',
  'view.side': 'split two windows double', 'view.start': 'home start page welcome begin new', 'level.simple': 'mode level beginner easy fewer', 'level.studio': 'mode level normal', 'level.advanced': 'mode level expert pro everything more',
  'song.length': 'time signature bars meter', 'song.trackrename': 'name', 'view.theme': 'dark light mode night colours appearance',
  'find.tempo': 'bpm speed', 'find.finish': 'master mastering loud louder', 'find.save': 'autosave store keep', 'view.snap': 'quantise grid',
  'find.sounds': 'library loops samples storage files disk', 'find.instruments': 'synth piano guitar drum kit soundfont sf2 preset', 'find.chains': 'preset effects vocal voice guitar bass piano keys drums chain reverb macro',
  'find.effects': 'reverb eq equaliser equalizer compressor delay echo limiter distortion chorus gate de-esser insert sidechain ducking', 'find.patch': 'synth oscillator filter envelope lfo patch', 'find.notes': 'quantize grid legato arpeggiator transpose velocity humanize scale midi',
  'find.plugins': 'vst plug-in hosted wam',
  'find.audio': 'autotune pitch correction warp time stretch slice cut normalise gain silence tempo detect', 'find.slice': 'slice sampler sample pads beat loop', 'find.print': 'pdf sheet music notation', 'find.meters': 'lufs level peak phase stereo reference analyser',
  'find.bus': 'send return aux submix group stack route routing output', 'view.generate': 'beat song maker instrumental create write style trap drill lofi house techno random compose', 'view.master': 'master limiter loudness lufs final chain', 'song.freeze': 'cpu render unfreeze', 'song.bounce': 'render print to audio flatten',
};
