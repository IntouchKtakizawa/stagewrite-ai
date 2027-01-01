import { beforeEach, describe, expect, it, vi } from 'vitest';
import { delayOf, keepDelay, measuredOtherwise, wireless, type Route } from './delays';

const usb: Route = { input: 'USB Interface', output: 'Speakers', rate: 48000, buffer: 'interactive' };

describe('delays that are remembered', () => {
  beforeEach(() => { const m = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }); });
  it('come back with the device they were measured on, also when it is the default one', () => {
    keepDelay(usb, 12.5);
    keepDelay({ ...usb, input: 'Built-in' }, 30);
    expect(delayOf(usb)).toBe(12.5);
    expect(delayOf({ ...usb, input: 'Default - USB Interface', output: 'Default - Speakers' })).toBe(12.5);
    expect(delayOf({ ...usb, input: 'Built-in' })).toBe(30);
  });
  it.each<Partial<Route>>([{ buffer: 'playback' }, { rate: 44100 }, { output: 'Headphones' }])('do not count with %o, and say that they were measured otherwise', (other) => {
    keepDelay(usb, 12.5);
    expect(delayOf({ ...usb, ...other })).toBeNull();
    expect(measuredOtherwise({ ...usb, ...other })).toBe(true);
    expect([measuredOtherwise(usb), measuredOtherwise({ ...usb, input: 'Never seen' })]).toEqual([false, false]);
  });
  it('are replaced and forgotten, and survive nonsense in the storage', () => {
    keepDelay(usb, 12.5); keepDelay(usb, 13);
    expect(delayOf(usb)).toBe(13);
    keepDelay(usb, null);
    expect(delayOf(usb)).toBeNull();
    localStorage.setItem('sw4:delays', '{"a":1}');
    expect(delayOf(usb)).toBeNull();
  });
});

describe('wireless sound', () => {
  it.each([[['Studio Mic', 'Headset (Bluetooth)'], 0.01, true], [['Headset (Hands-Free AG Audio)'], 0, true], [['Speakers'], 0.18, true], [['Bluetoothless', 'My AirPods stand'], 0.02, false], [[], 0, false]])('%o with %d s is %s', (names, late, is) => expect(wireless(names, late)).toBe(is));
});
