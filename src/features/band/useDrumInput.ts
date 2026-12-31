// Playing pads by hand, from the computer keyboard and from MIDI, and writing the hits into a pattern.
import { useEffect, useRef } from 'react';
import { engine } from '../../audio/engine';
import { getTransport } from '../../app/transport';
import { patternTicks, stepTicks, swingOf } from '../../audio/patterns';
import { secondsToTicks, ticksToSeconds } from '../../music/timing';
import type { Pad, Pattern, PatternBlock } from '../../state/daw';
import type { Track } from '../../state/project';
import { ACCENT_VEL, nearestStep } from '../../state/patterns';
import { claimMidi } from '../pianoroll/midi';
import { parseMidi } from '../pianoroll/record';

/** Keys for pads, in the order of the pads: three rows of the keyboard from the bottom. By place on the keyboard, so it works in every layout. */
export const PAD_KEYS = [...'ZXCVBNM'].concat([...'ASDFGHJKL'], [...'QWERTYUIOP']).map((k) => `Key${k}`);
const KEY_VEL = 100;

interface Input {
  track: Track;
  pads: readonly Pad[];
  pattern: Pattern | null;
  /** Letters play pads. */
  keys: boolean;
  recording: boolean;
  bpm: number;
  /** The block of this pattern that sounds at a tick. */
  blockAt: (tick: number) => PatternBlock | null;
  write: (note: number, step: number, vel: number) => void;
  /** A pad was played, to light it up. */
  onHit: (note: number) => void;
}

/** Which step a hit at a tick of the song belongs to, and how many ticks remain until that step is due (negative when it has passed). */
export function placeHit(tick: number, block: PatternBlock, pattern: Pick<Pattern, 'steps' | 'swing' | 'grid'>, share = 1): { step: number; ahead: number } {
  const length = patternTicks(pattern), at = (((tick - block.start + (block.lead ?? 0)) % length) + length) % length, step = nearestStep(pattern, at, share);
  const due = step * stepTicks(pattern) + swingOf(pattern, step, pattern.swing * share);
  return { step, ahead: step === 0 && at > length / 2 ? length - at : due - at };
}

export function useDrumInput(input: Input) {
  const ref = useRef(input);
  useEffect(() => { ref.current = input; });

  /** `at` is when the key went down, on the page clock. */
  const hit = useRef((note: number, vel: number, at: number): (() => void) => {
    const { track, pads, pattern, recording, bpm, blockAt, write, onHit } = ref.current;
    if (!pads.some((x) => x.note === note)) return () => {};
    // On the channel of the track, so its effects are heard and choke groups work against the pattern.
    const release = engine.hold(track.instrument, note, vel / 127, track.id, track.patch);
    onHit(note);
    if (recording && pattern && engine.playing && !getTransport().pos?.countIn) {
      // Just after a loop begins again, the key may have gone down before the block does.
      const tick = engine.tick - secondsToTicks(Math.max(0, performance.now() - at) / 1000, bpm), block = blockAt(engine.tick) ?? blockAt(tick);
      if (block) {
        const { step, ahead } = placeHit(tick, block, pattern, pattern.lanes.find((l) => l.note === note)?.swing);
        // Written before its step is due, the hit would be played a second time at once.
        setTimeout(() => write(note, step, vel), ahead > 0 ? ticksToSeconds(ahead, bpm) * 1000 + 30 : 0);
      }
    }
    return release;
  });

  const { keys } = input;
  useEffect(() => {
    if (!keys) return;
    const down = new Map<string, () => void>();
    const onDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const el = e.target as Element | null;
      if (el?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open], [role="menu"]')) return;
      const pad = ref.current.pads[PAD_KEYS.indexOf(e.code)];
      if (!pad) return;
      e.preventDefault(); e.stopPropagation();
      if (e.repeat || down.has(e.code)) return;
      down.set(e.code, hit.current(pad.note, e.shiftKey ? ACCENT_VEL : KEY_VEL, e.timeStamp || performance.now()));
    };
    const onUp = (e: KeyboardEvent) => { down.get(e.code)?.(); down.delete(e.code); };
    const all = () => { down.forEach((r) => r()); down.clear(); };
    // Before the shortcuts of the app, which use letters as well.
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', all);
    return () => { window.removeEventListener('keydown', onDown, true); window.removeEventListener('keyup', onUp, true); window.removeEventListener('blur', all); all(); };
  }, [keys]);

  useEffect(() => {
    const held = new Map<number, () => void>();
    const off = claimMidi((e) => {
      const m = e.data && parseMidi(e.data);
      if (!m || m.type === 'pedal') return;
      held.get(m.pitch)?.(); held.delete(m.pitch);
      if (m.type === 'on') held.set(m.pitch, hit.current(m.pitch, m.vel, e.timeStamp || performance.now()));
    });
    return () => { off(); held.forEach((r) => r()); };
  }, []);

  /** Play a pad from the screen. */
  return hit;
}
