// MusicXML code is only loaded when somebody imports or exports a score.
import type { Project } from '../../state/schema';

const load = () => import('../score/musicxml');

export const toMusicXml = async (p: Project): Promise<string> => (await load()).exportMusicXml(p);
/** Throws an Error whose message can be shown as it is. */
export const fromMusicXml = async (xml: string): Promise<Project> => (await load()).importMusicXml(xml);
