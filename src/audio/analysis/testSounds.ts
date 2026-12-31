// Sounds with known answers, for the tests. Nothing in the app imports this.

/** Random numbers that are the same every time for the same seed. */
export const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export const RATE = 44100;
export const silence = (seconds: number, rate = RATE) => new Float32Array(Math.round(seconds * rate));
export const addNoise = (x: Float32Array, level: number, seed = 1) => { const r = random(seed); for (let i = 0; i < x.length; i++) x[i] += (r() * 2 - 1) * level; return x; };

export type Hit = 'click' | 'kick' | 'snare' | 'hat';
/** Add a hit whose first sample is at `at`. */
export function hit(x: Float32Array, kind: Hit, at: number, gain = 1, rate = RATE, seed = 7) {
  const r = random(seed + Math.round(at)), length = Math.round(rate * { click: 0.02, kick: 0.25, snare: 0.18, hat: 0.05 }[kind]);
  let phase = 0;
  for (let i = 0; i < length && at + i < x.length; i++) {
    const t = i / rate;
    let v = 0;
    if (kind === 'click') v = Math.cos(2 * Math.PI * 1500 * t) * Math.exp(-t * 250);
    else if (kind === 'kick') { phase += (2 * Math.PI * (48 + 140 * Math.exp(-t * 35))) / rate; v = Math.cos(phase) * Math.exp(-t * 16); }
    else if (kind === 'snare') v = ((r() * 2 - 1) * 0.7 + Math.cos(2 * Math.PI * 190 * t) * 0.4) * Math.exp(-t * 24);
    else v = (r() * 2 - 1) * (i % 2 ? -1 : 1) * Math.exp(-t * 80);
    x[at + i] += v * gain;
  }
}

export interface Pattern { kick: string; snare: string; hat: string; /** 0 straight .. 1 triplet feel, on eighths. */ swing?: number }
export const PATTERNS: Record<string, Pattern> = {
  rock: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  house: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
  hiphop: { kick: 'x..x......x..x..', snare: '....x.......x..x', hat: 'x.x.x.x.x.xxx.x.' },
  breakbeat: { kick: 'x.x.......xx....', snare: '....x..x.x..x..x', hat: 'x.x.x.x.x.x.x.x.' },
  swung: { kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', swing: 0.8 },
};

/** A drum loop, with the first sample of every attack. Hits that start together count once. */
export function drumLoop(bpm: number, bars: number, p: Pattern, { lead = 0, rate = RATE, loose = 0, seed = 3 } = {}) {
  const beat = 60 / bpm, x = silence(lead + bars * 4 * beat, rate), at = new Set<number>(), r = random(seed);
  for (let i = 0; i < bars * 16; i++) {
    const s = i % 16, late = s % 4 === 2 ? (p.swing ?? 0) * (beat / 6) : 0, t = Math.round((lead + (i * beat) / 4 + late + (r() - 0.5) * loose) * rate);
    for (const [kind, gain] of [['kick', 0.9], ['snare', 0.7], ['hat', 0.25]] as const) if (p[kind][s] === 'x') { hit(x, kind, Math.max(0, t), gain * (0.85 + 0.15 * r()), rate, seed); at.add(Math.max(0, t)); }
  }
  return { x, onsets: [...at].sort((a, b) => a - b) };
}

/** Add a note with overtones, like a plucked or struck string. */
export function tone(x: Float32Array, pitch: number, from: number, seconds: number, gain = 0.15, rate = RATE, cents = 0) {
  const hz = 440 * 2 ** ((pitch - 69 + cents / 100) / 12), start = Math.round(from * rate), length = Math.round(seconds * rate);
  for (let i = 0; i < length && start + i < x.length; i++) {
    const t = i / rate, env = Math.min(1, t / 0.005) * Math.exp(-t * 1.4) * Math.min(1, (length - i) / (rate * 0.02));
    let v = 0;
    for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * hz * h * t) / h ** 1.3;
    x[start + i] += v * env * gain;
  }
}

/** Chords as steps above the tonic with a quality, played with a bass note. */
export function progression(tonic: number, chords: readonly (readonly [step: number, minor: boolean])[], { seconds = 1.2, rate = RATE, cents = 0 } = {}) {
  const x = silence(chords.length * seconds, rate);
  chords.forEach(([step, minor], i) => {
    const root = 48 + ((tonic + step) % 12);
    for (const p of [root - 12, root, root + (minor ? 3 : 4), root + 7, root + 12]) tone(x, p, i * seconds, seconds, 0.12, rate, cents);
  });
  return x;
}
