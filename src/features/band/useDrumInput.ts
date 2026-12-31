// Playing pads by hand, from the computer keyboard and from MIDI, and writing the hits into a pattern.
import { useEffect, useRef } from 'react';
import { engine } from '../../audio/engine';
import { getTransport } from '../../app/transport';
import { patternTicks, stepTicks, swingOf } from '../../audio/patterns';
import { secondsToTicks, ticksToSeconds } from '../../music/timing';
import type { Pad, Pattern, PatternBlock } from '../../state/daw';
import type { Track } from '../../state/project';
import { ACCENT_VEL, nearestStep } from '../../state/patterns';
import { repeatTicks, strikesBetween, type Repeat } from './repeat';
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
  write: (note: number, step: number, vel: number, roll?: number) => void;
  /** A pad that is held is struck again and again. */
  repeat: Repeat | null;
  /** A pad was played, to light it up. */
  onHit: (note: number) => void;
}

/** Which step a hit at a tick of the song belongs to, and how many ticks remain until that step is due (negative when it has passed). */
export function placeHit(tick: number, block: PatternBlock, pattern: Pick<Pattern, 'steps' | 'swing' | 'grid'>, share = 1): { step: number; ahead: number } {
  const length = patternTicks(pattern), at = (((tick - block.start + (block.lead ?? 0)) % length) + length) % length, step = nearestStep(pattern, at, share);
  const due = step * stepTicks(pattern) + swingOf(pattern, step, pattern.swing * share);
  return { step, ahead: step === 0 && at > length / 2 ? length - at : due - at };
}

/** Seconds that strikes are planned ahead, so that they are even however busy the page is. */
const AHEAD = 0.1;
/** Strike a pad for as long as it is held: with the steps of the pattern while that plays, at the tempo of the song otherwise. */
function strikeOn(ref: { readonly current: Input }, note: number, vel: number): () => void {
  let upTo = engine.ensure().currentTime, next = upTo + 0.005, written = -1;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (time: number, run: () => void) => { const t = setTimeout(() => { timers.delete(t); run(); }, Math.max(0, time - engine.ensure().currentTime) * 1000); timers.add(t); };
  const plan = () => {
    const { track, pattern, repeat, recording, bpm, blockAt, write, onHit } = ref.current, now = engine.ensure().currentTime, to = now + AHEAD;
    if (!repeat || !pattern) return;
    const strike = (time: number, dur: number) => { engine.strike(track.id, track.patch!, { pitch: note, time, dur, vel: vel / 127 }); later(time, () => onHit(note)); };
    const block = engine.playing && !getTransport().pos?.countIn ? blockAt(engine.tick) : null;
    if (block) {
      const lane = pattern.lanes.find((l) => l.note === note);
      for (const s of strikesBetween(engine.journey, Math.max(upTo, now - 0.02), to, block, pattern, repeat, lane?.swing)) {
        // What the pattern has there already, it plays itself.
        if (lane?.steps.some((x) => x.at === s.step) && written !== s.step) continue;
        strike(Math.max(s.time, now), s.dur);
        // Written before the step is over, what is left of it would be played a second time.
        if (recording && s.first) { written = s.step; later(s.time + Math.max(0.03, s.dur * repeat.per - AHEAD), () => write(note, s.step, vel, repeat.per)); }
      }
      next = to;
    } else {
      const every = ticksToSeconds(repeatTicks(pattern, repeat), bpm);
      for (; next <= to; next += every) strike(Math.max(next, now), every);
    }
    upTo = to;
  };
  plan();
  const clock = setInterval(plan, 25);
  // What is planned still comes, which is less than a tenth of a second. What was played is still written.
  return () => clearInterval(clock);
}

export function useDrumInput(input: Input) {
  const ref = useRef(input);
  useEffect(() => { ref.current = input; });

  /** `at` is when the key went down, on the page clock. */
  const hit = useRef((note: number, vel: number, at: number): (() => void) => {
    const { track, pads, pattern, recording, bpm, blockAt, write, onHit, repeat } = ref.current;
    if (!pads.some((x) => x.note === note)) return () => {};
    if (repeat && pattern) return strikeOn(ref, note, vel);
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
