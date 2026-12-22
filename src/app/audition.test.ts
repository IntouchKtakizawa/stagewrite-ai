import { describe, expect, it } from 'vitest';
import { createAudition, type AuditionRequest } from './audition';

/** Stands in for the engine: sounds load when the test says so. */
function fakeEngine() {
  const heard = new Set<() => void>();
  const loads: ((started: boolean) => void)[] = [];
  const fake = {
    playing: false, tick: 960, session: 0, loaded: 'song',
    subscribe(l: () => void): () => void { heard.add(l); return () => { heard.delete(l); }; },
    stop(): void { fake.session++; fake.playing = false; heard.forEach((l) => l()); },
    seek(t: number): void { fake.tick = t; heard.forEach((l) => l()); },
    async start(arr: { name: string }, _o: unknown, from: number): Promise<{ started: boolean; failed: number }> {
      if (fake.playing) fake.stop();
      const mine = ++fake.session;
      fake.loaded = arr.name; fake.tick = from;
      await new Promise<boolean>((r) => { loads.push(r); });
      if (mine !== fake.session) return { started: false, failed: 0 };
      fake.playing = true; heard.forEach((l) => l());
      return { started: true, failed: 0 };
    },
    ready() { loads.splice(0).forEach((r) => r(true)); },
    end() { fake.stop(); fake.tick = 0; },
  };
  return fake;
}
const ask = (key: string, from = 0) => ({ key, from, project: {}, options: {}, arrangement: { name: key } }) as unknown as AuditionRequest;
const setup = () => { const e = fakeEngine(); return { e, a: createAudition(e as unknown as Parameters<typeof createAudition>[0]) }; };

describe('audition', () => {
  it('puts the playhead back at the end, on stop, and when it is stopped from outside', async () => {
    for (const finish of ['end', 'stop', 'outside'] as const) {
      const { e, a } = setup(), going = a.start(ask('one', 0));
      expect(a.get()?.phase).toBe('loading');
      e.ready(); await going;
      expect(a.get()).toMatchObject({ key: 'one', phase: 'playing' });
      if (finish === 'end') e.end(); else if (finish === 'stop') a.stop(); else e.stop();
      await Promise.resolve();
      expect(a.get()).toBeNull();
      expect(e.playing).toBe(false);
      expect(e.tick).toBe(960);
    }
  });
  it('goes from one idea to the next and still returns to the first place', async () => {
    const { e, a } = setup(), one = a.start(ask('one', 0));
    e.ready(); await one;
    e.tick = 300;
    const two = a.start(ask('two', 100));
    expect(a.get()).toMatchObject({ key: 'two', phase: 'loading' });
    e.ready(); await two;
    expect(a.get()).toMatchObject({ key: 'two', phase: 'playing' });
    a.stop();
    expect(e.tick).toBe(960);
  });
  it('stopping while sounds load never starts it', async () => {
    const { e, a } = setup(), one = a.start(ask('one'));
    a.stop(); e.ready();
    expect(await one).toBeNull();
    expect(e.playing).toBe(false);
    expect(e.tick).toBe(960);
  });
  it('leaves the song playing when Play is pressed while an idea is loading', async () => {
    const { e, a } = setup(), one = a.start(ask('one'));
    const song = e.start({ name: 'song' }, {}, 480);
    e.ready(); await song; await one;
    expect(a.get()).toBeNull();
    expect(e.playing).toBe(true);
    expect(e.loaded).toBe('song');
  });
  it('clears itself when the audio cannot start', async () => {
    const { e, a } = setup();
    e.start = () => Promise.reject(new Error('no audio'));
    await expect(a.start(ask('one'))).rejects.toThrow('no audio');
    expect(a.get()).toBeNull();
  });
});
