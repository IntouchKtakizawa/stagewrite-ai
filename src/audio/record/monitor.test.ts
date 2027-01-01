import { describe, expect, it } from 'vitest';
import type { Insert } from '../../state/daw';
import { shortChain } from './monitor';

const fx = (type: string, on = true): Insert => ({ id: type, type, on, params: {} });

describe('the short way to the ears', () => {
  it('leaves out what answers late and hosted plugins, and keeps the rest in its order', () => {
    const { kept, skipped, seconds } = shortChain([fx('eq3'), fx('limiter'), fx('compressor'), fx('wam-vowel'), fx('reverb')], 48000);
    expect(kept.map((i) => i.id)).toEqual(['eq3', 'compressor', 'reverb']);
    expect(skipped.map((i) => i.id)).toEqual(['limiter', 'wam-vowel']);
    expect(seconds).toBe(0);
  });
  it('says nothing about effects that are off', () => expect(shortChain([fx('limiter', false), fx('eq3', false)], 48000)).toEqual({ kept: [], skipped: [], seconds: 0 }));
});
