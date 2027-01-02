import { defineConfig } from '@playwright/test';
import audio from './playwright.audio.config';

/**
 * Writes the beats of tests/beats as WAV files, to listen to and to measure. It is a tool and not a check, so it
 * is not part of any other run:
 *   BEATS_OUT=<folder> npx playwright test -c playwright.beats.config.ts
 */
export default defineConfig({ ...audio, testDir: 'tests/beats', timeout: 900_000, workers: Number(process.env.BEATS_WORKERS ?? 3) });
