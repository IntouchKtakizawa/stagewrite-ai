// Short help for whole pieces of work. A step can lead to its place in the app: `go` is a command, and `at` is the
// control it is about. Keys are written as {command id}, and shown as they are now, so no step can name a wrong one.
import type { EditorId } from '../../app/studio';

export interface Step { text: string; go?: string; at?: string }
export interface Topic { id: string; label: string; words: string; editors: readonly EditorId[]; steps: readonly Step[] }

const RECORD = '.transport .rec', TRACKS = '.arr-corner, .arr-heads', LANES = '.arr-lanes';
export const TOPICS: readonly Topic[] = [
  { id: 'voice', label: 'Record a voice or an instrument', words: 'microphone sing guitar vocals take beat instrumental backing track karaoke cover', editors: ['audio'], steps: [
    { text: 'To sing over a finished beat, import it first. Wear headphones, so that the microphone does not hear it.', go: 'file.import' },
    { text: 'Choose the microphone or interface, and look at its level.', go: 'play.input' },
    { text: 'Put the playhead where you want to begin, and press Record or {play.record}. Press it again to stop.', at: RECORD },
    { text: 'The recording is a region on its track. Choose it, then trim, fade or tune it in Audio.', at: '.arr-clip' },
  ] },
  { id: 'remix', label: 'Bring other parts into time with the song', words: 'remix stems loop stretch tempo match bpm warp', editors: ['audio'], steps: [
    { text: 'Import the parts, several at once if you like. Each gets a track of its own.', go: 'file.import' },
    { text: 'Open the menu of a region and choose Match the tempo of the song. In Simple it is under More. The pitch stays as it is.', at: '.arr-clip' },
    { text: 'To set the tempo of a part by hand, choose it and look under Tempo in Audio.', go: 'view.audio', at: '.editor-body' },
  ] },
  { id: 'melody', label: 'Write a melody with notes', words: 'midi piano roll draw instrument part quantise', editors: ['piano', 'score'], steps: [
    { text: 'Add a track for an instrument with {song.track}.', at: TRACKS },
    { text: 'Open the piano roll and take the pencil. Press where a note should be.', go: 'view.piano', at: '.pr-tools' },
    { text: 'Without a mouse, {notes.add} adds a note at the playhead, and the arrow keys move it.', go: 'view.piano', at: '.pr-scroll' },
    { text: 'Quantise with {notes.quantise} to bring the notes into time.', go: 'view.piano', at: '.pr-split, .pr-tools' },
  ] },
  { id: 'chords', label: 'Make a chord progression', words: 'harmony compose ideas key progression', editors: ['chords', 'lyrics'], steps: [
    { text: 'Type chords such as Am7 F C and press Add.', go: 'view.chords', at: '.ch-bar input' },
    { text: 'Or let StageWrite write some. {chord.ideas} opens ideas from music theory, and each can be heard first.', go: 'view.chords', at: '.ch-ideas' },
    { text: 'Lock the chords you like. New ideas then leave them alone.', go: 'view.chords', at: '.ch-bar' },
    { text: 'Add another section with {song.section}, and give it chords of its own.', at: '.arr-section-add' },
  ] },
  { id: 'drums', label: 'Make a drum beat', words: 'beat pattern step sequencer rhythm kick snare', editors: ['drums'], steps: [
    { text: 'Open Drums. Each row is a sound, and each square is a step in time.', go: 'view.drums', at: '.editor-body' },
    { text: 'Press squares to place hits, and play with {play.toggle} while you work.', at: '.transport .play' },
    { text: 'Let only this section go round with {play.loopsection}, to hear it again and again.', at: LANES },
  ] },
  { id: 'generate', label: 'Generate a beat or a whole song', words: 'generator instrumental trap drill lofi house techno style prompt describe', editors: ['generate'], steps: [
    { text: 'Open Generator and describe the beat: style, mood, tempo, key and instruments. Or choose them in the lists.', go: 'view.generate', at: '.generate' },
    { text: 'Press Generate new song. Every part gets its own track, and your other songs stay in Projects.', go: 'view.generate', at: '.generate' },
    { text: 'To change one instrument, press New take beside it. The rest stays as it is, and {edit.undo} takes it back.', go: 'view.generate', at: '.generate' },
    { text: 'For other chords, press New take beside Chord progression. Bass, chords and melodies follow them, and the drums stay.', go: 'view.generate', at: '.generate' },
  ] },
  { id: 'sampler', label: 'Make a kit out of a recording', words: 'sample chop slice pads mpc', editors: ['sampler'], steps: [
    { text: 'Open the sampler and choose a sound file, or a sound you recorded.', go: 'view.sampler', at: '.editor-body' },
    { text: 'Cut it into pads, by its hits or into equal parts.', go: 'view.sampler', at: '.sm-chop, .sm-start' },
    { text: 'Play the pads with 1 to 4, Q to R, A to F and Z to V. With Record of the sampler on, what you play is written down.', go: 'view.sampler', at: '.sm-pads' },
    { text: 'The menu there keeps it as an instrument, for other songs too.', go: 'view.sampler', at: '[aria-label="Instrument menu"]' },
  ] },
  { id: 'takes', label: 'Keep the best of several takes', words: 'comping loop recording retake punch', editors: [], steps: [
    { text: 'Loop the section with {play.loopsection}.', go: 'play.loopsection', at: LANES },
    { text: 'Press Record or {play.record}, and go round as often as you like. Every pass is a take of its own.', at: RECORD },
    { text: 'Choose the recording, then show its takes with the number on it.', at: '.arr-clip-takes' },
    { text: 'Drag over the best part of each take. {takes.next} goes to the next take. No take is deleted.', at: '.take-clip' },
  ] },
  { id: 'mix', label: 'Mix with levels and effects', words: 'fader pan eq reverb compressor balance automation', editors: ['mixer'], steps: [
    { text: 'Start with the faders alone, until every part can be heard.', go: 'view.mixer', at: '.editor-body' },
    { text: 'Choose a track, then a ready-made sound for it or a single effect.', go: 'find.effects', at: '.browser' },
    { text: 'Show automation with {view.automation}, and draw a level that changes with the song.', at: '[aria-label="Show automation"], [aria-label="Hide automation"], .arr-lanes' },
  ] },
  { id: 'master', label: 'Finish and export a song', words: 'mastering loudness wav mp3 flac stems release', editors: ['master'], steps: [
    { text: 'Open Mastering, choose a starting point and use its chain.', go: 'view.master', at: '.mastering' },
    { text: 'Measure the song there. It tells you how loud it is and whether it clips.', go: 'view.master', at: '.mastering' },
    { text: 'Export with {file.export}: one sound file, a stem for each track, MIDI or a score.', go: 'file.export' },
  ] },
  { id: 'keep', label: 'Keep a song safe, or move it to another device', words: 'backup package save share transfer computer phone', editors: [], steps: [
    { text: 'Songs are saved in this browser as you work. Clearing its data removes them, so keep a copy elsewhere.' },
    { text: 'Export with {file.export} and choose Package. It holds the song and every sound in it.', go: 'file.export' },
    { text: 'On the other device, open that file with Import, {file.import}.', go: 'file.import' },
    { text: 'Projects can back up all songs at once, with or without their sound, and keeps older versions of each.', go: 'file.projects', at: '.stage' },
  ] },
];
