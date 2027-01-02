// How a song was generated, as it is kept in the song. It comes out of files that nobody has checked, so
// everything is limited here. The writers themselves are in music/generate and are not needed to open a song.
import { GEN_MOODS, ROLES, STYLES, type GenMood, type GenRecipe, type GenSettings, type Role, type SectionKind, type StyleId } from '../music/generate/types';
import { clampBpm, MODES, type ModeId } from '../music/theory';
import { isObj, listOf, num, oneOf, safeId, unit, within } from './parse';

export const SECTION_KINDS = ['intro', 'verse', 'pre', 'hook', 'bridge', 'build', 'drop', 'breakdown', 'outro'] as const satisfies readonly SectionKind[];
export const GEN_LIMITS = { secondsMin: 8, secondsMax: 900, wants: 8, sections: 256, mark: 64 * 64, seed: 2 ** 31 - 1 };

const known = <T extends string>(x: unknown, list: readonly T[]): T | null => (typeof x === 'string' && (list as readonly string[]).includes(x) ? (x as T) : null);
const seedOf = (x: unknown) => Math.round(within(x, 0, GEN_LIMITS.seed, 1));

/** Settings with every value inside its limits. What is missing or wrong gets a middle value. */
export function parseSettings(x: unknown): GenSettings | null {
  if (!isObj(x)) return null;
  const style = known<StyleId>(x.style, STYLES);
  if (!style) return null;
  const sounds: GenSettings['sounds'] = {};
  if (isObj(x.sounds)) for (const r of ROLES) { const id = safeId(x.sounds[r]); if (id) sounds[r] = id; }
  return {
    style, bpm: clampBpm(num(x.bpm) ?? 120), tonic: ((Math.round(num(x.tonic) ?? 0) % 12) + 12) % 12, mode: oneOf<ModeId>(x.mode, MODES, 'minor'), mood: known<GenMood>(x.mood, GEN_MOODS) ?? 'chill',
    energy: unit(x.energy, 0.5), complexity: unit(x.complexity, 0.5), swing: unit(x.swing, 0), seconds: Math.round(within(x.seconds, GEN_LIMITS.secondsMin, GEN_LIMITS.secondsMax, 120)),
    bassWeight: unit(x.bassWeight, 0.5), drumVariation: unit(x.drumVariation, 0.5), melodyComplexity: unit(x.melodyComplexity, 0.5),
    acoustic: unit(x.acoustic, 0.5), space: unit(x.space, 0.5), groove: unit(x.groove, 0.5), ...(safeId(x.palette) ? { palette: safeId(x.palette)! } : {}),
    roles: ROLES.filter((r) => Array.isArray(x.roles) && x.roles.includes(r)), sounds,
    wants: listOf(x.wants, GEN_LIMITS.wants, (w): GenSettings['wants'][number] | null => {
      const section = isObj(w) ? known<SectionKind>(w.section, SECTION_KINDS) : null, manner = isObj(w) ? known(w.manner, ['cinematic', 'sparse', 'long'] as const) : null;
      return section ? { section, ...(manner ? { manner } : {}) } : null;
    }),
  };
}

/** Null when it is not one that this version can go by. The song is then an ordinary one. */
export function parseRecipe(x: unknown): GenRecipe | null {
  const settings = isObj(x) && (x.v === 1 || x.v === 2) ? parseSettings(x.settings) : null;
  if (!isObj(x) || !settings) return null;
  const sections: Record<string, SectionKind> = {}, seen = new Set<Role>();
  if (isObj(x.sections)) for (const [id, kind] of Object.entries(x.sections).slice(0, GEN_LIMITS.sections)) { const k = known<SectionKind>(kind, SECTION_KINDS); if (k && safeId(id)) sections[id] = k; }
  return {
    v: x.v === 2 ? 2 : 1, seed: seedOf(x.seed), settings, sections,
    parts: listOf(x.parts, ROLES.length, (p) => {
      const role = isObj(p) ? known<Role>(p.role, ROLES) : null, trackId = isObj(p) ? safeId(p.trackId) : null;
      if (!isObj(p) || !role || !trackId || seen.has(role)) return null;
      seen.add(role);
      return { role, trackId, seed: seedOf(p.seed), mark: typeof p.mark === 'string' ? p.mark.slice(0, GEN_LIMITS.mark) : '', ...(typeof p.groove === 'number' ? { groove: unit(p.groove, 0.5) } : {}), ...(safeId(p.palette) ? { palette: safeId(p.palette)! } : {}) };
    }),
  };
}
