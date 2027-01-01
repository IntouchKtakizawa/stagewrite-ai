// Local microphone pitch detection (YIN). Audio never leaves the device.

export interface PitchReading { freq: number; midi: number; cents: number; clarity: number }

type AudioSession = { type: string };
const session = () => (navigator as Navigator & { audioSession?: AudioSession }).audioSession;

export class Tuner {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private buf = new Float32Array(SIZE);
  private raf = 0;
  /** Increments on every start and stop, so that an answer to the permission question can tell it came too late. */
  private run = 0;
  /** What the browser calls the input that is listened to. */
  get input(): string { return this.stream?.getAudioTracks()[0]?.label ?? ''; }

  /**
   * Resolves true once it is listening, or false if stop() was called first. `onLost` is called when the
   * microphone goes away by itself, such as when it is unplugged. `device` is the input that was chosen for
   * recording. When it is not there, the browser takes another one.
   */
  async start(onReading: (r: PitchReading | null, level: number) => void, onLost?: () => void, device: string | null = null): Promise<boolean> {
    const mine = ++this.run;
    const listen = (from: object) => navigator.mediaDevices.getUserMedia({ audio: { ...from, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const stream = await (device ? listen({ deviceId: { exact: device } }).catch((e: unknown) => {
      if (/^(OverconstrainedError|NotFoundError)$/.test((e as Error)?.name)) return listen({});
      throw e;
    }) : listen({}));
    if (mine !== this.run) { stream.getTracks().forEach((t) => t.stop()); return false; }
    this.stream = stream;
    try {
      // The engine asks iOS for a playback-only session, which cannot record.
      const s = session();
      if (s) try { s.type = 'play-and-record'; } catch { /* unsupported */ }
      const ctx = this.ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = SIZE;
      ctx.createMediaStreamSource(stream).connect(analyser);
      stream.getTracks().forEach((t) => t.addEventListener('ended', () => { if (mine === this.run) { this.stop(); onLost?.(); } }));
      let smooth: number | null = null;
      let frame = 0;
      const loop = () => {
        this.raf = requestAnimationFrame(loop);
        if (frame++ % 2) return;
        analyser.getFloatTimeDomainData(this.buf);
        let rms = 0;
        for (const x of this.buf) rms += x * x;
        rms = Math.sqrt(rms / this.buf.length);
        const r = rms > 0.005 ? detectPitch(this.buf, ctx.sampleRate) : null;
        if (!r || r.clarity < 0.85) { onReading(null, rms); return; }
        smooth = smooth === null || Math.abs(Math.log2(r.freq / smooth)) > 0.04 ? r.freq : smooth * 0.75 + r.freq * 0.25;
        onReading({ ...toNote(smooth), clarity: r.clarity }, rms);
      };
      loop();
      return true;
    } catch (e) { this.stop(); throw e; }
  }

  /** Stop listening and hand the microphone back. */
  stop() {
    this.run++;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    void this.ctx?.close().catch(() => {});
    this.ctx = undefined;
    const s = session();
    if (s) try { s.type = 'playback'; } catch { /* unsupported */ }
  }
}

export function toNote(freq: number): Omit<PitchReading, 'clarity'> {
  const at = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(at);
  return { freq, midi, cents: (at - midi) * 100 };
}

const SIZE = 4096;
/** Compared stretch of sound. At least one whole period of the lowest string, or the pitch wobbles. */
const WINDOW = 2048;
const LOWEST = 27, HIGHEST = 1500;
/** Below this a delay counts as a match. The first match is the pitch; later ones are octaves under it. */
const MATCH = 0.12;

/** The pitch of a buffer of at least 4096 samples, or null when there is none to be found. */
export function detectPitch(buf: Float32Array, sampleRate: number): { freq: number; clarity: number } | null {
  const maxTau = Math.min(buf.length - WINDOW - 1, Math.ceil(sampleRate / LOWEST));
  const d = new Float32Array(maxTau + 1);
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < WINDOW; i++) { const delta = buf[i] - buf[i + tau]; sum += delta * delta; }
    running += sum;
    d[tau] = running ? (sum * tau) / running : 1;
  }
  let tau = Math.floor(sampleRate / HIGHEST);
  while (tau <= maxTau && d[tau] >= MATCH) tau++;
  if (tau >= maxTau) return null;
  while (tau + 1 < maxTau && d[tau + 1] < d[tau]) tau++;
  // The true minimum lies between samples. A high note is only some 45 samples long, so this matters.
  const a = d[tau - 1], b = d[tau], c = d[tau + 1];
  const bend = a - 2 * b + c;
  return { freq: sampleRate / (bend > 0 ? tau + (a - c) / (2 * bend) : tau), clarity: 1 - b };
}

export const TUNING_PRESETS: Record<string, { label: string; notes: number[] }> = {
  guitar: { label: 'Guitar, standard', notes: [40, 45, 50, 55, 59, 64] },
  dropd: { label: 'Guitar, drop D', notes: [38, 45, 50, 55, 59, 64] },
  dadgad: { label: 'Guitar, DADGAD', notes: [38, 45, 50, 55, 57, 62] },
  halfdown: { label: 'Guitar, a semitone down', notes: [39, 44, 49, 54, 58, 63] },
  bass: { label: 'Bass, standard', notes: [28, 33, 38, 43] },
  ukulele: { label: 'Ukulele, GCEA', notes: [67, 60, 64, 69] },
  chromatic: { label: 'Any note', notes: [] },
};
