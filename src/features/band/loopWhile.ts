// Going round in one place for as long as it plays. When it stops, the loop of the user is back as it was.
import { getUi, setUi } from '../../app/studio';
import { getTransport } from '../../app/transport';
import { engine } from '../../audio/engine';
import type { ProjectApi } from '../../state/project';

type Region = { start: number; end: number };
let now: { api: ProjectApi; song: string; region: Region; was: Region | null; loop: boolean; ran: boolean } | null = null;

/** Neither the region nor the switch is put back if it was changed meanwhile, because then it is what the user wants. */
function restore() {
  if (!now) return;
  const { api, song, region, was, loop } = now;
  now = null;
  if (getUi().loopRegion !== region) return;
  setUi({ loopRegion: was });
  if (!loop && api.current().id === song && api.current().playback.loop) api.update((p) => ({ ...p, playback: { ...p.playback, loop: false } }), { record: false });
}
engine.subscribe(() => {
  if (!now) return;
  if (engine.playing) now.ran = true;
  // Going to another place stops and starts again.
  else if (now.ran) setTimeout(() => { if (!engine.playing && getTransport().status === 'stopped') restore(); });
});

export function loopWhilePlaying(api: ProjectApi, region: Region) {
  const { playback, id } = api.current();
  now = { api, song: id, region, was: now ? now.was : getUi().loopRegion, loop: now ? now.loop : playback.loop, ran: engine.playing };
  setUi({ loopRegion: region });
  if (!playback.loop) api.update((p) => ({ ...p, playback: { ...p.playback, loop: true } }), { record: false });
}
