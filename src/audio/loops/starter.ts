// The loops and single sounds that come with StageWrite. Each is a few lines of notes for one of its own kits or synthesisers,
// so there is no file to download and nobody else's recording in it. Melodic ones are written in steps of the scale and take
// the key of the song; those of one style share their chords, so they fit together.
import type { ModeId } from '../../music/theory';

export type LoopKind = 'Drums' | 'Percussion' | 'Bass' | 'Chords' | 'Melody' | 'One-shots';
interface Base { id: string; name: string; kind: LoopKind; style: string; tags: readonly string[] }
export interface DrumLoop extends Base { bars: number; bpm: number; kit: string; swing: number; /** GM note to its steps, sixteen a bar: X loud, x plain, o soft, . barely. */ lanes: Readonly<Record<number, string>> }
export interface NoteLoop extends Base { bars: number; bpm: number; mode: ModeId; preset: string; /** The tonic is the first one from this note up. */ low: number; notes: readonly LoopNote[] }
export interface OneShot extends Base { /** A piece of a kit, or a preset and the note it plays. */ sound: { drum: string } | { preset: string; note: number; beats: number } }
export type StarterSound = DrumLoop | NoteLoop | OneShot;
/** Steps and scale degrees, where 0 is the tonic and 7 the one above it. */
export interface LoopNote { at: number; len: number; degree: number }

export const isShot = (l: StarterSound): l is OneShot => 'sound' in l;
export const isDrumLoop = (l: StarterSound): l is DrumLoop => 'kit' in l;
export const isNoteLoop = (l: StarterSound): l is NoteLoop => 'notes' in l;
export const LOOP_DRAG = 'loop:';

const LANES: Record<string, number> = {
  K: 36, R: 37, S: 38, C: 39, G: 40, F: 41, H: 42, L: 43, P: 44, O: 46, T: 48, X: 49, D: 51, tamb: 54, cow: 56, bongoH: 60, bongoL: 61, congaM: 62, congaH: 63, congaL: 64,
  timbH: 65, timbL: 66, agogoH: 67, agogoL: 68, cabasa: 69, shaker: 70, claves: 75, woodH: 76, woodL: 77, triM: 80, tri: 81,
  rim2: 90, hat2: 91, snap: 92, perc: 93, perc2: 94, crackle: 95, boom: 101, stutter: 105,
};
const drums = (id: string, name: string, style: string, kit: string, bpm: number, lanes: Record<string, string>, swing = 0, kind: 'Drums' | 'Percussion' = 'Drums'): DrumLoop => ({
  id, name, kind, style, kit, bpm, swing, tags: [style.toLowerCase(), kind.toLowerCase(), 'loop'], bars: Math.max(...Object.values(lanes).map((s) => s.length)) / 16,
  lanes: Object.fromEntries(Object.entries(lanes).map(([k, s]) => [LANES[k], s])),
});
/** Notes are written as step:length:degrees. */
const notes = (id: string, name: string, kind: 'Bass' | 'Chords' | 'Melody', style: string, preset: string, bpm: number, mode: ModeId, bars: number, line: string): NoteLoop => ({
  id, name, kind, style, preset, bpm, mode, bars, low: { Bass: 28, Chords: 55, Melody: 62 }[kind], tags: [style.toLowerCase(), kind.toLowerCase(), 'loop'],
  notes: line.trim().split(/\s+/).flatMap((w) => { const [at, len, degrees] = w.split(':'); return degrees.split(',').map((d) => ({ at: Number(at), len: Number(len), degree: Number(d) })); }),
});
const shot = (id: string, name: string, tags: string, sound: OneShot['sound']): OneShot => ({ id, name, kind: 'One-shots', style: '', tags: [...tags.split(' '), 'one-shot'], sound });

/** One bar of steps on each root, a bar for a root. `d` is the degree above it. */
const over = (roots: number[], bar: string) => roots.flatMap((r, i) => bar.split(' ').map((w) => { const [at, len, d] = w.split(':').map(Number); return `${at + i * 16}:${len}:${r + d}`; })).join(' ');
/** Close positions of the chords on some degrees, so that they lie near each other. */
const CLOSE: Record<number, string> = { 0: '0,2,4', 2: '-1,2,4', 3: '0,3,5', 4: '-1,1,4', 5: '0,2,5', 6: '-1,1,3' };
const SEVENTH: Record<number, string> = { 0: '0,2,4,6', 2: '-1,1,2,4', 3: '0,2,3,5', 4: '-1,1,3,4', 5: '0,2,4,5' };
const chords = (roots: number[], bar: string, by = CLOSE) => roots.flatMap((r, i) => bar.split(' ').map((w) => { const [at, len] = w.split(':').map(Number); return `${at + i * 16}:${len}:${by[r]}`; })).join(' ');

const POP = [0, 4, 5, 3], ROCK = [0, 3, 4, 3], LOFI = [3, 2, 5, 0], HOUSE = [0, 5, 2, 4], TRAP = [0, 0, 5, 4], FUNK = [0, 3], BALLAD = [0, 5, 3, 4];
const DRILL = [0, 0, 5, 6], RAGE = [0, 5, 2, 6], DEEP = [0, 3], NEON = [5, 6, 0, 0], SILK = [3, 4, 2, 5], FUTURE = [5, 6, 0, 2];

/** Ids are remembered as favourites: never rename one. */
export const STARTER: readonly StarterSound[] = [
  drums('d-pop', 'Straight pop beat', 'Pop', 'studio', 110, { K: 'X-------x-x-----X-------x-x---x-', S: '----X-------X-------X-------X--o', H: 'x-o-x-o-x-o-x-o-x-o-x-o-x-o-x---', O: '------------------------------x-' }),
  drums('d-pop-four', 'Pop on every beat', 'Pop', 'studio', 118, { K: 'X---x---X---x---', C: '----X-------X---', H: '--x---x---x---x-', tamb: 'o-o-x-o-o-o-x-o-' }),
  drums('d-rock', 'Big rock beat', 'Rock', 'rock', 124, { X: 'x-------------------------------', K: 'X-----x-X-------X-----x-X-x-----', S: '----X-------X-------X-------X-xx', H: 'x-x-x-x-x-x-x-x-x-x-x-x-x-x-x---' }),
  drums('d-rock-half', 'Half-time rock', 'Rock', 'rock', 140, { K: 'X-----x---x-----X---x-----x-----', S: '--------X---------------X-------', D: 'x---x---x---x---x---x---x---x---' }),
  drums('d-boombap', 'Dusty boom bap', 'Hip-hop', 'dusty', 90, { K: 'X------x--x-----X-x----x--x-----', S: '----X-------X--.----X-------X---', H: 'x-o-x-o-x-o-x-o-x-o-x-o-x-oox-o-' }, 0.4),
  drums('d-trap', 'Trap rolls', 'Trap', 'trap', 140, { K: 'X-----x---x-----X--x------x-----', C: '--------X---------------X-------', H: 'x-x-x-x-x-x-xoxox-x-x-xxx-x-xooo' }),
  drums('d-lofi', 'Late-night lo-fi', 'Lo-fi', 'dusty', 78, { K: 'X-----o---x-----X------x--x-----', R: '----x-------x-------x-------x---', H: 'o-o-o-o-o-o-o-o-o-o-o-o-o-o-o.o-', shaker: '..o...o...o...o...o...o...o...o.' }, 0.5),
  drums('d-house', 'Classic house', 'House', 'house', 124, { K: 'X---X---X---X---X---X---X---X---', C: '----x-------x-------x-------x---', O: '--x---x---x---x---x---x---x---x-', H: 'o--oo--oo--oo--oo--oo--oo--oo-oo' }),
  drums('d-techno', 'Warehouse techno', 'Techno', 'techno', 132, { K: 'X---X---X---X---', H: 'o-x-o-x-o-x-o-x-', C: '------------x---', R: '---o------o--o--' }),
  drums('d-funk', 'Tight funk break', 'Funk', 'seventies', 104, { K: 'X-x-------x--x--X-x-------x-----', S: '----X--.-.--X--.----X--.-.--X-.o', H: 'x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-' }),
  drums('d-brush', 'Brushed ballad', 'Ballad', 'brushes', 72, { K: 'x---------o-----x---------o-----', S: '----x--.----x-------x--.----x-o-', D: 'x---x-o-x---x-o-x---x-o-x---x-o-' }, 0.3),
  drums('d-electro', 'Machine electro', 'Electro', 'electro', 112, { K: 'X-----x---x-----X--x--x---x-----', S: '----X-------X-------X-------X---', H: 'xoxoxoxoxoxoxoxoxoxoxoxoxoxoxoxo', cow: '--x---x-------x---x---x---------' }),
  drums('d-drill', 'Sliding drill beat', 'Drill', 'drill', 142, { K: 'X-----x----X----X--x------x-----', S: '--------X-------------------X---', rim2: '-----------o--x------o----------', H: 'x--x--x---x--x--x--x--x---x--xoo', perc2: '--------------------------o--o--' }),
  drums('d-drill-bounce', 'Drill with ghost snares', 'Drill', 'drill', 140, { K: 'X--x------x-----X-----x--x------', S: '--------X--o--o-----o-------X--o', C: '--------x-------------------x---', H: 'x--x--x--x--x-x-x--x--x-xoxoxoxo', O: '--------------x-----------------' }),
  drums('d-trap-hard', 'Hard trap bounce', 'Trap', 'hardtrap', 150, { K: 'X--X------X-----X--X--X---X-----', S: '--------X---------------X-------', C: '--------x---------------x-----oo', H: 'x-x-x-x-x-xxx-x-x-x-xxxxx-x-xoxo', O: '------x---------------x---------' }),
  drums('d-trap-roll', 'Fast hat rolls', 'Trap', 'hardtrap', 144, { K: 'X---------x---x-X-----x---x-----', S: '--------X---------------X-------', H: 'xoxox-x-xxxxx-x-x-xoxoxoxxxxXXXX', hat2: '------x---------------x---------', perc: '------------o-----------------o-' }),
  drums('d-boombap-crunch', 'Crunchy boom bap', 'Hip-hop', 'boombap', 92, { K: 'X-o----x--X-----X--x---o--X-----', S: '----X--.----X-------X--.-.--X---', H: 'x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-', O: '--------------------------x-----', crackle: 'x-------------------------------' }, 0.45),
  drums('d-lofi-dust', 'Dusty head nod', 'Lo-fi', 'lofi', 74, { K: 'X------o--x-----X-o-------x-----', S: '----x-------x--.----x-------x---', H: 'o-o-o-x-o-o-o-x-o-o-o-x-o-o-o.x-', snap: '------------o---------------o---', crackle: 'x-------------------------------' }, 0.55),
  drums('d-house-deep', 'Deep minimal house', 'House', 'deephouse', 122, { K: 'X---X---X---X---X---X---X---X---', C: '----x-------x-------x-------x---', O: '--o---o---o---o---o---o---o---o-', H: 'o..oo..oo..oo..oo..oo..oo..oo.oo', R: '---x--x----x------x--x-----x--x-', shaker: 'o.x.o.x.o.x.o.x.o.x.o.x.o.x.o.x.' }, 0.2),
  drums('d-house-jack', 'Jacking house', 'House', 'house', 126, { K: 'X---X---X---X---X---X---X---X-x-', C: '----X-------X-------X-------X---', S: '-------o--o------------o--o-oxxx', O: '--x---x---x---x---x---x---x---x-', tamb: 'o-x-o-x-o-x-o-x-o-x-o-x-o-x-o-x-' }),
  drums('d-edm', 'Festival build and drop', 'EDM', 'festival', 128, { X: 'X-------------------------------', K: 'X---X---X---X---X---X---X---X-x-', C: '----X-------X-------X-------X---', O: '--X---X---X---X---X---X---X---X-', H: 'o-o-o-o-o-o-o-o-o-o-o-o-o-oxoxox' }),
  drums('d-techno-hard', 'Hard techno drive', 'Techno', 'hardtechno', 145, { K: 'X---X---X---X---X---X---X---X---', boom: '--x---x---x---x---x---x---x---x-', O: '--x---x---x---x---x---x---x---x-', C: '----x-------x-------x-------x---', perc: '---o--o----o------o--o-----o--oo', D: 'o-o-o-o-o-o-o-o-o-o-o-o-o-o-o-o-' }),
  drums('d-synthwave', 'Night drive', 'Synthwave', 'synthwave', 100, { K: 'X-------X-x-----X-------X-x-----', S: '----X-------X-------X-------X---', H: 'x-o-x-o-x-o-x-o-x-o-x-o-x-o-x---', O: '------------------------------x-', T: '----------------------------x---', L: '-----------------------------xx-', F: '-------------------------------X' }),
  drums('d-rnb', 'Smooth R&B pocket', 'R&B', 'rnb', 88, { K: 'X-----x--x------X--x------x-----', S: '----x-------x-------x-------x---', snap: '----x-------x-------x-------x---', H: 'x-o-xoo-x-o-x-o-x-o-xoo-x-oox-o-', R: '---o------o------------o--o-----' }, 0.3),
  drums('d-hyper', 'Glitching rush', 'Hyper', 'glitch', 160, { K: 'X-----X---X-----X--X--X---X-X---', S: '----X-------X-------X-------X-xx', H: 'xxxxx-x-xxxxx-x-xxxxx-x-xxxxxxxx', perc: '--x--x----x--x----x--x----x-x-x-', stutter: '------------------------x-------' }),

  drums('p-congas', 'Congas', 'Latin', 'hands', 104, { congaM: 'x-o-x-o-x-o-x---x-o-x-o-x-o-x---', congaH: '------------x-x-------------x-x-', congaL: '------x---------------xx--------' }, 0, 'Percussion'),
  drums('p-shaker', 'Shaker', 'Pop', 'hands', 110, { shaker: 'x.o.x.o.x.o.x.o.' }, 0.2, 'Percussion'),
  drums('p-clave', 'Clave and bell', 'Latin', 'hands', 96, { claves: 'x--x--x-----x-x-x--x--x-----x-x-', agogoH: 'x---o-x---o-x---x---o-x---o-x---', agogoL: '--x-----x-----x---x-----x-----x-' }, 0, 'Percussion'),
  drums('p-tamb', 'Tambourine', 'Rock', 'studio', 120, { tamb: 'o-o-X-o-o-o-X-o-' }, 0, 'Percussion'),
  drums('p-bongos', 'Bongos', 'Lo-fi', 'hands', 88, { bongoH: 'x-ox-ox-x-ox-o--', bongoL: '------------x-x-', cabasa: '--o---o---o---o-' }, 0.3, 'Percussion'),
  drums('p-wood', 'Wood blocks', 'House', 'hands', 124, { woodH: 'x--x--x---x--x--', woodL: '-----x------x---', triM: '--o---o---o---o-' }, 0, 'Percussion'),

  notes('b-pop', 'Pop roots', 'Bass', 'Pop', 'bass-finger', 110, 'major', 4, over(POP, '0:6:0 6:2:0 8:6:0 14:2:4')),
  notes('b-rock', 'Driving eighths', 'Bass', 'Rock', 'bass-pick', 124, 'major', 4, over(ROCK, '0:2:0 2:2:0 4:2:0 6:2:0 8:2:0 10:2:0 12:2:0 14:2:0')),
  notes('b-trap', 'Long 808', 'Bass', 'Trap', 'bass-boom', 140, 'minor', 4, over(TRAP, '0:6:0 6:4:0 10:6:0')),
  notes('b-lofi', 'Walking lo-fi', 'Bass', 'Lo-fi', 'bass-upright', 78, 'major', 4, over(LOFI, '0:6:0 6:2:4 8:4:2 12:4:4')),
  notes('b-house', 'Offbeat house', 'Bass', 'House', 'bass-house', 124, 'minor', 4, over(HOUSE, '2:2:0 6:2:0 10:2:0 13:1:0 14:2:7')),
  notes('b-techno', 'Rolling techno', 'Bass', 'Techno', 'bass-techno', 132, 'minor', 1, '1:1:0 2:1:0 3:1:0 5:1:0 6:1:0 7:1:0 9:1:0 10:1:0 11:1:0 13:1:0 14:1:2 15:1:0'),
  notes('b-funk', 'Slapped octaves', 'Bass', 'Funk', 'bass-slap', 104, 'minor', 2, over(FUNK, '0:2:0 3:1:7 6:1:0 7:1:7 10:2:0 13:1:4 14:2:7')),
  notes('b-ballad', 'Slow roots', 'Bass', 'Ballad', 'bass-round', 72, 'major', 4, over(BALLAD, '0:12:0 12:4:4')),
  notes('b-drill', 'Sliding 808', 'Bass', 'Drill', 'bass-boom-hold', 142, 'minor', 4, over(DRILL, '0:5:0 5:3:0 8:3:0 11:3:7 14:2:4')),
  notes('b-trap-hard', 'Fuzzed 808 bounce', 'Bass', 'Trap', 'bass-boom-fuzz', 150, 'minor', 4, over(RAGE, '0:3:0 3:5:0 10:4:0 14:2:0')),
  notes('b-boombap', 'Worn bass line', 'Bass', 'Hip-hop', 'bass-dust', 92, 'minor', 2, '0:3:0 3:2:0 7:2:4 10:3:3 14:2:2 16:3:0 19:3:0 23:2:6 26:3:5 30:2:4'),
  notes('b-house-deep', 'Rounded deep house', 'Bass', 'House', 'bass-deep', 122, 'minor', 2, over(DEEP, '0:2:0 3:2:0 6:1:7 7:2:0 10:2:0 13:1:4 14:2:6')),
  notes('b-techno-hard', 'Rumbling sixteenths', 'Bass', 'Techno', 'bass-rumble', 145, 'minor', 1, '1:3:0 5:3:0 9:3:0 13:3:0'),
  notes('b-synthwave', 'Running octaves', 'Bass', 'Synthwave', 'bass-neon', 100, 'minor', 4, over(NEON, '0:1:0 1:1:0 2:1:7 3:1:0 4:1:0 5:1:0 6:1:7 7:1:0 8:1:0 9:1:0 10:1:7 11:1:0 12:1:0 13:1:0 14:1:7 15:1:7')),
  notes('b-rnb', 'Silky roots', 'Bass', 'R&B', 'bass-silk', 88, 'major', 4, over(SILK, '0:5:0 6:3:0 9:3:0 13:1:4 14:2:2')),
  notes('b-edm', 'Offbeat wide bass', 'Bass', 'EDM', 'bass-wide', 128, 'minor', 4, over(FUTURE, '2:2:0 6:2:0 10:2:0 14:2:0')),

  notes('c-pop', 'Electric piano chords', 'Chords', 'Pop', 'ep-tine', 110, 'major', 4, chords(POP, '0:6 6:6 12:4')),
  notes('c-rock', 'Strummed eighths', 'Chords', 'Rock', 'gtr-steel', 124, 'major', 4, chords(ROCK, '0:4 4:2 6:2 10:2 12:2 14:2')),
  notes('c-lofi', 'Sleepy sevenths', 'Chords', 'Lo-fi', 'ep-lofi', 78, 'major', 4, chords(LOFI, '0:10 10:6', SEVENTH)),
  notes('c-house', 'House stabs', 'Chords', 'House', 'keys-house-stab', 124, 'minor', 4, chords(HOUSE, '0:2 3:2 6:2 10:2 13:2')),
  notes('c-trap', 'Dark pad', 'Chords', 'Trap', 'pad-tape', 140, 'minor', 4, chords(TRAP, '0:16')),
  notes('c-funk', 'Clipped guitar', 'Chords', 'Funk', 'gtr-funk', 104, 'minor', 2, chords(FUNK, '0:1 3:1 4:1 7:1 10:1 11:1 14:1', SEVENTH)),
  notes('c-ballad', 'Slow strings', 'Chords', 'Ballad', 'strings-ensemble', 72, 'major', 4, chords(BALLAD, '0:16')),
  notes('c-techno', 'Echoing chord', 'Chords', 'Techno', 'organ-house', 132, 'minor', 2, '3:2:0,2,4 11:2:0,2,4 19:2:0,2,4 26:2:0,2,4 29:2:0,2,4'),
  notes('c-drill', 'Short dark choir', 'Chords', 'Drill', 'choir-stab', 142, 'minor', 4, chords(DRILL, '0:5 8:3 14:2')),
  notes('c-boombap', 'Worn string stabs', 'Chords', 'Hip-hop', 'strings-dust', 92, 'minor', 2, chords([0, 5], '0:6 7:3 12:4', SEVENTH)),
  notes('c-house-deep', 'Deep house sevenths', 'Chords', 'House', 'chords-deep', 122, 'minor', 2, chords(DEEP, '0:2 3:3 10:2 13:3', SEVENTH)),
  notes('c-techno-hard', 'Hard stabs', 'Chords', 'Techno', 'stab-hard', 145, 'minor', 2, '3:2:0,4 6:2:0,4 11:2:0,4 19:2:0,4 22:2:0,4 27:2:2,5 30:2:2,5'),
  notes('c-synthwave', 'Wide brass', 'Chords', 'Synthwave', 'brass-neon', 100, 'minor', 4, chords(NEON, '0:16')),
  notes('c-rnb', 'Silky sevenths', 'Chords', 'R&B', 'ep-silk', 88, 'major', 4, chords(SILK, '0:7 7:5 13:3', SEVENTH)),
  notes('c-future', 'Pumping future chords', 'Chords', 'EDM', 'chords-future', 128, 'minor', 4, chords(FUTURE, '0:3 3:3 6:4 10:3 13:3')),

  notes('m-pop', 'Bright plucks', 'Melody', 'Pop', 'pluck-tropical', 110, 'major', 4, '0:2:4 3:2:4 6:2:2 8:4:4 16:2:4 19:2:4 22:2:1 24:4:4 32:2:5 35:2:5 38:2:2 40:4:7 48:2:5 51:2:4 54:2:3 56:6:2'),
  notes('m-rock', 'Ringing lead', 'Melody', 'Rock', 'lead-square', 124, 'major', 4, '0:6:4 6:2:2 8:8:0 16:6:5 22:2:3 24:8:0 32:6:4 38:2:6 40:8:8 48:8:7 56:8:5'),
  notes('m-lofi', 'Glass keys', 'Melody', 'Lo-fi', 'ep-glass', 78, 'major', 4, '2:2:5 4:4:7 10:4:4 18:2:4 20:4:6 26:4:2 34:2:4 36:4:7 42:4:5 50:2:2 52:8:4'),
  notes('m-house', 'Rolling arpeggio', 'Melody', 'House', 'pluck-saw', 124, 'minor', 4, [[0, 2, 4, 7], [0, 2, 5, 7], [-1, 2, 4, 6], [-1, 1, 4, 6]].flatMap((c, b) => [0, 1, 2, 3, 1, 2, 3, 1].map((k, i) => `${b * 16 + i * 2}:2:${c[k]}`)).join(' ')),
  notes('m-trap', 'Bell line', 'Melody', 'Trap', 'pluck-glass', 140, 'minor', 4, '0:4:7 6:2:6 8:4:4 16:4:7 22:2:8 24:4:9 32:4:7 38:2:5 40:4:2 48:4:6 54:2:4 56:6:1'),
  notes('m-funk', 'Brass answers', 'Melody', 'Funk', 'brass-stab', 104, 'minor', 2, '6:1:4 8:2:6 12:1:4 22:1:3 24:2:5 27:1:4 28:3:3'),
  notes('m-ballad', 'Soft lead', 'Melody', 'Ballad', 'lead-soft', 72, 'major', 4, '0:8:4 8:4:2 12:4:4 16:12:5 28:4:4 32:8:3 40:4:5 44:4:7 48:16:6'),
  notes('m-chip', 'Chip tune', 'Melody', 'Electro', 'lead-chip-pulse', 112, 'major', 2, '0:2:0 2:2:2 4:2:4 6:2:7 8:2:4 10:2:2 12:4:4 16:2:3 18:2:5 20:2:7 22:2:10 24:2:7 26:2:5 28:4:4'),
  notes('m-drill', 'High dark strings', 'Melody', 'Drill', 'strings-night', 142, 'minor', 4, '0:6:4 6:2:3 8:8:2 16:6:4 22:2:5 24:8:4 32:6:7 38:2:5 40:8:4 48:6:6 54:2:4 56:8:3'),
  notes('m-trap-bell', 'Dark bell loop', 'Melody', 'Trap', 'bell-night', 150, 'minor', 2, '0:3:0 3:3:2 6:2:4 8:3:3 11:3:2 14:2:1 16:3:0 19:3:2 22:2:5 24:3:4 27:5:2'),
  notes('m-boombap', 'Worn flute', 'Melody', 'Hip-hop', 'flute-dust', 92, 'minor', 2, '2:2:4 4:3:6 7:1:4 8:4:3 14:2:2 16:3:4 20:2:2 22:6:0'),
  notes('m-synthwave', 'Running arpeggio', 'Melody', 'Synthwave', 'arp-neon', 100, 'minor', 4, [[0, 2, 5, 7], [1, 3, 6, 8], [0, 2, 4, 7], [0, 2, 4, 9]].flatMap((c, b) => Array.from({ length: 16 }, (_, i) => `${b * 16 + i}:1:${c[[0, 1, 2, 3, 2, 1, 2, 3][i % 8]]}`)).join(' ')),
  notes('m-synthwave-lead', 'Neon lead line', 'Melody', 'Synthwave', 'lead-neon', 100, 'minor', 4, '0:6:7 6:2:6 8:8:5 16:6:8 22:2:7 24:8:6 32:12:7 44:4:4 48:16:2'),
  notes('m-rnb', 'Silky answer', 'Melody', 'R&B', 'lead-silk', 88, 'major', 4, '4:2:4 6:2:5 8:6:7 20:2:6 22:2:5 24:6:4 36:2:2 38:2:4 40:6:6 52:2:5 54:2:4 56:8:2'),
  notes('m-house-deep', 'Minimal clicks', 'Melody', 'House', 'pluck-click', 122, 'minor', 2, '0:1:0 3:1:4 6:1:7 8:1:4 11:1:6 14:1:2 16:1:0 19:1:4 22:1:9 25:1:7 27:1:4 30:1:6'),
  notes('m-techno-hard', 'Dark sequence', 'Melody', 'Techno', 'arp-dark', 145, 'minor', 1, '0:1:0 1:1:0 2:1:7 3:1:0 4:1:1 5:1:0 6:1:0 7:1:7 8:1:0 9:1:2 10:1:0 11:1:0 12:1:7 13:1:0 14:1:1 15:1:0'),
  notes('m-future', 'Chopped voice line', 'Melody', 'EDM', 'voice-cut', 128, 'minor', 4, '0:2:7 3:2:7 6:1:6 7:3:7 12:2:4 14:2:5 16:2:8 19:2:8 22:1:7 23:3:8 28:4:6 32:2:7 35:2:7 38:1:6 39:3:4 44:4:2 48:2:4 51:2:6 54:2:7 56:6:9'),

  shot('s-kick', 'Deep kick', 'kick drum', { drum: 'deepboom-kick' }), shot('s-kick-house', 'House kick', 'kick drum house', { drum: 'house-kick' }), shot('s-kick-rock', 'Rock kick', 'kick drum rock', { drum: 'rock-kick' }),
  shot('s-snare', 'Dry snare', 'snare drum', { drum: 'studio-snare' }), shot('s-snare-gated', 'Gated snare', 'snare drum', { drum: 'gated-snare' }), shot('s-clap', 'Trap clap', 'clap drum trap', { drum: 'trap-clap' }), shot('s-rim', 'Dusty rim', 'rim drum', { drum: 'dusty-rim' }),
  shot('s-hat', 'Closed hat', 'hat cymbal drum', { drum: 'house-hat' }), shot('s-open', 'Open hat', 'hat cymbal drum', { drum: 'house-open' }), shot('s-crash', 'Crash cymbal', 'crash cymbal drum', { drum: 'studio-crash' }),
  shot('s-riser', 'Riser', 'riser fx transition', { preset: 'fx-riser', note: 60, beats: 8 }), shot('s-impact', 'Impact', 'impact fx hit', { preset: 'fx-impact', note: 48, beats: 4 }), shot('s-sweep', 'Sweep', 'sweep fx transition', { preset: 'fx-sweep', note: 60, beats: 8 }), shot('s-zap', 'Zap', 'zap fx', { preset: 'fx-zap', note: 60, beats: 1 }),
  shot('s-kick-drill', 'Short drill kick', 'kick drum drill trap', { drum: 'drill-kick' }), shot('s-kick-hard', 'Hard techno kick', 'kick drum techno', { drum: 'hardtechno-kick' }), shot('s-snare-crunch', 'Crunchy snare', 'snare drum boom bap', { drum: 'boombap-snare' }), shot('s-snare-hard', 'Hard trap snare', 'snare drum trap', { drum: 'hardtrap-snare' }),
  shot('s-snap', 'Finger snap', 'snap clap drum r&b', { drum: 'rnb-snap' }), shot('s-hat-tight', 'Tight trap hat', 'hat cymbal drum trap', { drum: 'hardtrap-hat' }), shot('s-808', 'Clean 808', '808 bass trap', { preset: 'bass-boom-clean', note: 33, beats: 4 }),
  shot('s-swell', 'Reverse swell', 'reverse fx transition', { preset: 'fx-swell', note: 60, beats: 2 }), shot('s-fall', 'Noise fall', 'fall fx transition', { preset: 'fx-fall-noise', note: 48, beats: 4 }), shot('s-tape-stop', 'Tape stop', 'fx transition lo-fi', { preset: 'fx-tape-stop', note: 60, beats: 2 }), shot('s-boom', 'Distant boom', 'impact fx hit', { preset: 'fx-hit-far', note: 36, beats: 6 }),
  shot('s-crackle', 'Record crackle', 'vinyl texture lo-fi', { drum: 'motion-crackle' }), shot('s-rain', 'Rain', 'weather texture noise', { drum: 'motion-rain' }), shot('s-riser-noise', 'Noise riser', 'riser fx transition', { drum: 'motion-riser' }),
];
const byId = new Map(STARTER.map((l) => [l.id, l]));
/** The one a drag carries, or null for a sound of the user. */
export const starterOf = (id: string): StarterSound | null => (id.startsWith(LOOP_DRAG) ? byId.get(id.slice(LOOP_DRAG.length)) ?? null : null);
