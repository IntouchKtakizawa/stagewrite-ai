import { useState } from 'react';
import { liveArrangement, liveDesk, liveMix } from '../../audio/frozen';
import { engine } from '../../audio/engine';
import { audition } from '../../app/audition';
import type { Command } from '../../app/commands';
import { getRecording } from '../../app/recording';
import { getUi, setUi, useStudio, useUi } from '../../app/studio';
import type { MenuItem } from '../../components/Menu';
import { tempoOf } from '../../music/tempo';
import { chooseTake, clipEnd } from '../../state/clips';
import type { AudioClip } from '../../state/daw';
import { thawChanged } from '../../state/freeze';
import type { Project } from '../../state/project';
import { addFlat, canComp, choosePart, dropTake, heardAt, isComped, isPiece, isWaiting, keepHeard, lanesOf, swapTake, takeNumber } from '../../state/takes';
import { flatten } from './flatten';
import { passagesOf, showTakes, useOpenTakes } from './rows';

const name = (lanes: readonly AudioClip[], c: AudioClip) => `Take ${takeNumber(lanes, c)}, ${c.length.toFixed(1)} s`;
/** The take that a clip on the timeline is, or is a part of. */
export const takeOf = (p: Project, c: AudioClip) => { const lanes = lanesOf(p, c.takes); return isPiece(c) ? lanes.find((l) => l.take === c.take) ?? null : c; };

/** Everything that can be done with the takes of a passage, for the menus, the keys and the rows. */
export function useTakes() {
  const { api, project: p, toast } = useStudio();
  const ids = useUi((s) => s.clipIds), trackId = useUi((s) => s.trackId), open = useOpenTakes();
  const [busy, setBusy] = useState(false);
  const picked = p.clips.filter((c) => ids.has(c.id)), one = picked.length === 1 ? picked[0] : null;
  const recording = () => { const on = ['recording', 'saving'].includes(getRecording().status); if (on) toast('Stop the recording first.'); return on; };

  /** One step of undo. What is heard at that place afterwards is selected. */
  const edit = (takes: string, tick: number, run: (p: Project) => Project) => {
    const now = api.current(), next = run(now);
    if (next === now) return false;
    api.update((prev) => (prev === now ? next : run(prev)));
    const heard = heardAt(next, takes, tick);
    if (heard) setUi({ clipIds: new Set([heard.id]), trackId: heard.trackId });
    return true;
  };
  /** Another take for the selected clip: all of the passage, or the part that was split off. */
  const swap = (clip: AudioClip, takeId: string) => {
    if (!edit(clip.takes!, clip.start + 1, (x) => swapTake(x, clip.id, takeId)) && isPiece(clip) && takeOf(p, clip)?.id !== takeId) toast('That take has no sound in this part.');
  };
  const step = (by: number) => {
    if (!one?.takes) return;
    const lanes = lanesOf(p, one.takes), i = lanes.findIndex((l) => l.id === takeOf(p, one)?.id);
    swap(one, lanes[(i + by + lanes.length) % lanes.length].id);
  };
  const choose = (takeId: string) => { const c = p.clips.find((x) => x.id === takeId)!; edit(c.takes!, engine.tick, (x) => chooseTake(x, takeId)); };
  /** Hear this take from one place to another. */
  const part = (takeId: string, from: number, to: number) => {
    const c = p.clips.find((x) => x.id === takeId)!;
    if (!canComp(p, c.takes)) { toast('A take that loops cannot be put together with others. Switch its loop off first.'); return; }
    edit(c.takes!, (Math.max(from, c.start) + Math.min(to, clipEnd(p, c))) / 2, (x) => choosePart(x, takeId, from, to));
  };

  /** Play the song with this take in it, from a place in it to its end, without choosing it. */
  const listen = async (takeId: string, at?: number) => {
    const key = `take:${takeId}`;
    if (audition.get()?.key === key) { audition.stop(); return; }
    const c = p.clips.find((x) => x.id === takeId);
    if (!c || recording()) return;
    let temp = chooseTake(p, takeId);
    // Beside a soloed track, or on a muted one, it would be silent.
    const soloing = p.tracks.some((t) => t.solo) || p.buses.some((b) => b.solo) || Object.values(p.playback.solo).some(Boolean);
    temp = thawChanged(p, { ...temp, tracks: temp.tracks.map((t) => (t.id === c.trackId ? { ...t, mute: false, solo: soloing || t.solo } : t)) });
    const arrangement = liveArrangement(temp), end = Math.min(arrangement.total, Math.ceil(clipEnd(p, c))), from = at !== undefined && at < end - 1 ? Math.max(0, Math.round(at)) : c.start;
    if (end <= from) { toast('This take is after the end of the song.'); return; }
    try {
      await audition.start({ key, project: temp, from, arrangement: { ...arrangement, total: end }, options: { bpm: p.bpm, tempo: tempoOf(temp), desk: liveDesk(temp), humanize: p.playback.humanize, metronome: false, countIn: false, loop: null, mix: liveMix(temp) } });
    } catch { toast('This take could not be played.', undefined, true); }
  };

  const drop = (takeId: string) => { const c = p.clips.find((x) => x.id === takeId)!; if (edit(c.takes!, engine.tick, (x) => dropTake(x, takeId))) toast('The take was left out of the song. Its file stays in My Sounds.'); };
  const keep = (takes: string) => {
    const now = api.current(), next = keepHeard(now, takes);
    if (next === now) return;
    api.update((prev) => (prev === now ? next : keepHeard(prev, takes)));
    toast('Only what is heard is left. The files of the other takes stay in My Sounds.');
  };
  const flat = async (takes: string) => {
    const before = api.current(), title = before.tracks.find((t) => t.id === lanesOf(before, takes)[0]?.trackId)?.name ?? 'Recording';
    const own = (x: Project) => x.clips.filter((c) => c.takes === takes);
    setBusy(true);
    try {
      const { info, gain } = await flatten(before, takes, `${title}, put together`), now = api.current();
      if (now.id !== before.id || own(now).length !== own(before).length || own(now).some((c, i) => c !== own(before)[i])) { toast('The takes were changed meanwhile, so nothing was put in their place. The new recording is in My Sounds.'); return; }
      if (edit(takes, engine.tick, (x) => addFlat(x, takes, info, `${title}, put together`, gain))) toast('One recording now plays in their place. All the takes are still there.');
      else toast('This song has no room for more recordings.');
    } catch (e) { toast(e instanceof Error ? e.message : 'The takes could not be put together.', undefined, true); } finally { setBusy(false); }
  };

  /** The takes of the selected clip, to choose one by name. */
  const chooseItems = (clip: AudioClip | null): MenuItem[] => {
    if (!clip?.takes) return [];
    const lanes = lanesOf(p, clip.takes), mine = takeOf(p, clip);
    return lanes.map((c) => ({ id: c.id, label: name(lanes, c), checked: !clip.mute && c.id === mine?.id, run: () => swap(clip, c.id) }));
  };
  /** The same, with what can be done to all of them. */
  const items = (): MenuItem[] => {
    if (!one?.takes) return [];
    const takes = one.takes;
    return [
      { id: 'show', label: 'Show takes', checked: open.has(one.trackId), run: () => showTakes(one.trackId) },
      ...chooseItems(one).map((m, i) => (i ? m : { ...m, rule: true })),
      { id: 'flatten', label: 'Flatten to one recording', rule: true, disabled: busy || !isComped(p, takes), hint: isComped(p, takes) ? undefined : 'One take is heard already', run: () => void flat(takes) },
      { id: 'keep', label: 'Keep only what is heard', run: () => keep(takes) },
    ];
  };
  /** For the row of a take. It stands for the passage of the selected clip, or the one at the playhead. */
  const rowItems = (track: string, takeId: string): MenuItem[] => {
    const c = p.clips.find((x) => x.id === takeId)!, region = getUi().loopRegion, used = !isWaiting(c) || p.clips.some((x) => isPiece(x) && x.takes === c.takes && x.take === c.take), mine = one?.takes === c.takes && isPiece(one) ? one : null;
    return [
      { id: 'listen', label: audition.get()?.key === `take:${takeId}` ? 'Stop' : 'Listen', run: () => void listen(takeId) },
      { id: 'whole', label: 'Use the whole take', checked: !c.mute, rule: true, run: () => choose(takeId) },
      { id: 'loop', label: 'Use inside the loop region', disabled: !region, hint: region ? undefined : 'No loop set', run: () => part(takeId, region!.start, region!.end) },
      { id: 'part', label: 'Use for the selected part', disabled: !mine, hint: mine ? undefined : 'Split the recording first', run: () => swap(mine!, takeId) },
      { id: 'drop', label: 'Leave out this take', danger: true, rule: true, disabled: used, hint: used ? 'It is heard' : undefined, run: () => drop(takeId) },
      { id: 'hide', label: 'Hide takes', rule: true, run: () => showTakes(track, false) },
    ];
  };
  /** Which passage the row of a take stands for. */
  const inRow = (track: string, number: number): AudioClip | null => {
    const all = passagesOf(p, track).flatMap((g) => g.lanes.filter((c) => takeNumber(g.lanes, c) === number)), at = engine.tick;
    const away = (c: AudioClip) => (at < c.start ? c.start - at : Math.max(0, at - clipEnd(p, c)));
    return all.find((c) => c.takes === one?.takes) ?? all.sort((a, b) => away(a) - away(b))[0] ?? null;
  };

  const lanes = one?.takes ? lanesOf(p, one.takes) : [], shown = trackId !== null && open.has(trackId), any = trackId !== null && passagesOf(p, trackId).length > 0;
  const why = 'select a recording with more than one take';
  const commands: Command[] = [
    { id: 'takes.show', label: 'Show takes', menu: 'View', group: 'tracks', checked: shown && any, enabled: any, why: 'the selected track has one take of everything', run: () => showTakes(trackId!) },
    { id: 'takes.next', label: 'Next take', menu: 'Edit', group: 'clip', keys: ['Alt+V'], enabled: lanes.length > 1, why, run: () => step(1) },
    { id: 'takes.previous', label: 'Previous take', menu: 'Edit', group: 'clip', keys: ['Alt+Shift+V'], enabled: lanes.length > 1, why, run: () => step(-1) },
  ];
  return { busy, swap, choose, part, listen, items, chooseItems, rowItems, inRow, commands };
}
export type Takes = ReturnType<typeof useTakes>;
