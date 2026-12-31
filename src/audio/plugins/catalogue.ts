// The plugins that come with StageWrite. A plugin runs with the same rights as the app itself: it could
// read every song on the device. So only plugins that were looked at and built in are loaded, and there
// is on purpose no way to load one from an address. To add one, put it in src/plugins and list it here.
import type { WebAudioModule } from '@webaudiomodules/api';
import { VOWEL_ID, VOWEL_PARAMS, VOWEL_VERSION } from '../../plugins/vowel/params';
import type { EffectBase } from '../fx/types';

export interface PluginModule { createInstance(group: string, ctx: BaseAudioContext, state?: unknown): Promise<WebAudioModule> }
export interface PluginEffect extends EffectBase {
  plugin: { identifier: string; vendor: string; version: string; licence: string; format: 'WAM 2'; load(): Promise<PluginModule> };
}

/** Types of hosted plugins begin with this, so that they are told apart from our own effects before anything is loaded. */
export const PLUGIN = 'wam-';
export const PLUGINS: readonly PluginEffect[] = [{
  id: `${PLUGIN}vowel`, name: 'Vowel filter', category: 'EQ and filters', about: 'Makes a sound speak: slide from vowel to vowel, and make the throat longer or shorter.',
  params: VOWEL_PARAMS, tail: () => 0.1,
  presets: [
    { name: 'Ah', params: { vowel: 0 } }, { name: 'Ee', params: { vowel: 2, edge: 60 } }, { name: 'Ooh', params: { vowel: 4, edge: 40 } },
    { name: 'Giant', params: { vowel: 3, size: 145 } }, { name: 'Tiny', params: { vowel: 1, size: 68 } }, { name: 'Hint of a voice', params: { vowel: 0, edge: 25, mix: 45 } },
  ],
  plugin: { identifier: VOWEL_ID, vendor: 'StageWrite', version: VOWEL_VERSION, licence: 'MIT', format: 'WAM 2', load: async () => (await import('../../plugins/vowel')).default as unknown as PluginModule },
}];
export const pluginOf = (type: string) => PLUGINS.find((p) => p.id === type);
