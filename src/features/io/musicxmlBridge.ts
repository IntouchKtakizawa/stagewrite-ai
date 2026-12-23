// MusicXML code is only loaded when somebody imports or exports a score.
import type { Project } from '../../state/schema';

const load = () => import('../score/musicxml');

export const toMusicXml = async (p: Project): Promise<string> => (await load()).exportMusicXml(p);
/** Throws an Error whose message can be shown as it is. `warnings` names what could not be kept. */
export const fromMusicXml = async (xml: string): Promise<{ project: Project; warnings: string[] }> => (await load()).importMusicXmlDetailed(xml);
