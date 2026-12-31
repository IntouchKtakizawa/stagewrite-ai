// A recording that was cut off when the page closed: asked about at the next start, and put back on its track.
// The microphone is a tone made in the page.
import { expect, test } from '@playwright/test';
import { openStudio } from './studio';
import { storedSong } from './song';

interface Song { tracks: { id: string; name: string }[]; clips: { trackId: string; name: string; start: number; length: number }[] }

test('a recording cut off by closing is put back on its track, and undo takes it off again', async ({ page, context }) => {
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(), osc = ctx.createOscillator(), out = ctx.createMediaStreamDestination();
      osc.connect(out); osc.start();
      return out.stream;
    };
  });
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await page.getByRole('button', { name: /^Record/ }).first().click();
  await expect.poll(() => page.evaluate(() => new Promise<number>((ok) => {
    const r = indexedDB.open('stagewrite-audio');
    r.onsuccess = () => { const c = r.result.transaction('chunks').objectStore('chunks').count(); c.onsuccess = () => { r.result.close(); ok(c.result); }; };
  })), { timeout: 20_000 }).toBeGreaterThan(2);
  await expect.poll(async () => (await storedSong<Song>(page)).tracks.some((t) => t.name === 'Recording')).toBe(true);
  expect((await storedSong<Song>(page)).clips).toHaveLength(0);

  const next = await context.newPage();
  await page.close({ runBeforeUnload: false });
  await next.goto('./');
  await expect(next.getByText('The recording "Recording 1" was cut off when StageWrite closed.')).toBeVisible();
  await next.getByRole('button', { name: 'Recover' }).click();
  await expect(next.getByText('Recovered, and back on its track.')).toBeVisible();
  await expect.poll(async () => (await storedSong<Song>(next)).clips.length).toBe(1);
  const song = await storedSong<Song>(next), [clip] = song.clips;
  expect(song.tracks.find((t) => t.id === clip.trackId)?.name).toBe('Recording');
  expect([clip.name, clip.start]).toEqual(['Recording 1 (recovered)', 0]);
  expect(clip.length).toBeGreaterThan(1.5);
  await next.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await storedSong<Song>(next)).clips.length).toBe(0);
  expect((await storedSong<Song>(next)).tracks.some((t) => t.name === 'Recording')).toBe(true);
  await next.reload();
  await expect(next.locator('.topbar')).toBeVisible();
  await next.waitForTimeout(1000);
  await expect(next.getByText('was cut off when StageWrite closed')).toHaveCount(0);
});
