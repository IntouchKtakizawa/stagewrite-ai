// What is shipped must be named, with its licence, in the file that the app shows.
import { expect, it } from 'vitest';
import lockText from '../package-lock.json?raw';
import text from '../public/licences.txt?raw';

it('names every package that the app is built from, in the version that is used', () => {
  const lock = JSON.parse(lockText) as { packages: Record<string, { version: string; dev?: boolean; license?: string }> };
  const called: Record<string, string> = {
    react: 'React', 'react-dom': 'React DOM', scheduler: 'Scheduler', vexflow: 'VexFlow', 'signalsmith-stretch': 'Signalsmith Stretch', '@webaudiomodules/sdk': 'Web Audio Modules SDK',
    '@fontsource-variable/fraunces': 'Fraunces', '@fontsource-variable/instrument-sans': 'Instrument Sans', '@fontsource/dm-mono': 'DM Mono',
  };
  const shipped = Object.entries(lock.packages).filter(([path, p]) => path.startsWith('node_modules/') && !p.dev);
  expect(shipped.length).toBeGreaterThan(5);
  for (const [path, p] of shipped) {
    const name = path.replace(/^.*node_modules\//, '');
    expect(text, name).toContain(`\n${called[name] ?? name} ${p.version}\n`);
    // A heading alone is not a notice.
    const notice = text.split(`\n${called[name] ?? name} ${p.version}\n`)[1].replace(/^=+\n/, '').split('\n====')[0];
    expect(notice, name).toMatch(/Copyright|ISC License/i);
    expect(notice.length, name).toBeGreaterThan(400);
    expect(p.license, name).toMatch(/^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|OFL-1\.1|CC0-1\.0)$/);
  }
});
