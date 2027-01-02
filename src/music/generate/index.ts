/**
 * The song generator. Everything here is plain data in and out: no sound, no network, and no randomness
 * besides the seed.
 *
 *   const { settings } = readRequest('dark trap at 145 BPM with deep 808s');   // or defaultsFor('trap')
 *   const song = asNewSong(generateSong(settings, seed));                      // an ordinary Project
 *   if (!wasEdited(song, 'bass') || (await ask())) { const r = regeneratePart(song, 'bass'); if (r.ok) use(r.project); else say(r.reason); }
 */
export { asNewSong, generateSong, anotherTake, editedOnChords, regenerateChords, regeneratePart, regenerateSection, wasEdited, type Regenerated } from './song';
export { readRequest, type ReadRequest } from './request';
export { defaultsFor, STYLE_INFO } from './styles';
export { canPlay, recordedName, ROLE_LABEL } from './sound';
export { GEN_MOODS, ROLES, STYLES, type GenMood, type GenRecipe, type GenSettings, type Role, type SectionKind, type StyleId } from './types';
export { PALETTES, paletteFor } from './palettes';
