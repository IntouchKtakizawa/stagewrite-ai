// What is shipped must be named, with its licence, in the file that the app shows.
import { describe, expect, it } from 'vitest';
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

// The package with the MP3 encoder calls itself MIT. That is its wrapper: the encoder in it is LAME, under the
// LGPL, which asks for a notice, the whole licence, the source, and a library that can be replaced. The owner
// agreed to these terms. Whoever removes one of them has to remove MP3 too.
describe('the MP3 encoder', () => {
  const part = (heading: string) => text.split(`\n${heading}\n${'='.repeat(72)}\n`)[1]?.split(`\n${'='.repeat(72)}\n`)[0] ?? '';
  const files = async () => {
    const [fs, zlib]: string[] = ['node:fs', 'node:zlib'];
    const { readFileSync } = await import(/* @vite-ignore */ fs) as { readFileSync: (path: string) => Uint8Array }, { gunzipSync } = await import(/* @vite-ignore */ zlib) as { gunzipSync: (b: Uint8Array) => Uint8Array };
    return { read: readFileSync, unpacked: (path: string) => new TextDecoder('latin1').decode(gunzipSync(readFileSync(path))) };
  };

  it('came with these packages, under these licences, and no others', () => {
    const { packages } = JSON.parse(lockText) as { packages: Record<string, { version: string; license?: string; dependencies?: Record<string, string> }> };
    const wrapper = packages['node_modules/wasm-media-encoders'], helpers = packages['node_modules/@swc/helpers'];
    // Another version may hold another LAME: then the source in public/source and the notices change with it.
    expect([wrapper.version, wrapper.license, Object.keys(wrapper.dependencies ?? {})]).toEqual(['0.7.0', 'MIT', ['@swc/helpers']]);
    expect([helpers.license, Object.keys(helpers.dependencies ?? {})]).toEqual(['Apache-2.0', []]);
  });

  it('is acknowledged as LAME, with its address, its whole licence, and how to replace it', () => {
    const lame = part('LAME 3.100');
    for (const words of ['This app uses LAME', 'https://lame.sourceforge.io/', 'The LAME Project', 'assets/mp3-*.wasm', 'Replacing it.', 'You may change LAME and use your own version']) expect(lame).toContain(words);
    for (const words of ['GNU LIBRARY GENERAL PUBLIC LICENSE', 'Version 2, June 1991', '6. As an exception to the Sections above', '16. IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW', 'END OF TERMS AND CONDITIONS']) expect(lame).toContain(words);
    expect(part('wasm-media-encoders 0.7.0')).toMatch(/Copyright \(c\) 2020-2024 arseneyr[^]*LAME[^]*musl/);
  });

  it('is offered with the source of LAME and of its wrapper, in the files that the notice names', async () => {
    const { read, unpacked } = await files(), named = [...part('LAME 3.100').matchAll(/source\/\S+\.tar\.gz/g)].map(([path]) => path);
    expect(named).toEqual(['source/lame-3.100-98db548.tar.gz', 'source/wasm-media-encoders-0.7.0-mp3.tar.gz']);
    const [lame, wrapper] = named.map((path) => unpacked(`public/${path}`));
    for (const file of ['libmp3lame/lame.c', 'libmp3lame/VbrTag.c', 'include/lame.h', 'configure', 'COPYING']) expect(lame).toContain(`lame-98db548e8e851defbba3184125ce10725355c332/${file}\0`);
    expect(lame).toMatch(/define LAME_MAJOR_VERSION +3 [^]*define LAME_MINOR_VERSION +100 /);
    for (const words of ['src/wasm/lame/lame_enc.c\0', 'src/wasm/common_params.h\0', 'lame_encode_buffer_ieee_float', '--disable-decoder']) expect(wrapper).toContain(words);
    // And what is shipped says that it is that version.
    const shipped = new TextDecoder('latin1').decode(read('node_modules/wasm-media-encoders/wasm/mp3.wasm'));
    for (const words of ['3.100\0', 'http://lame.sf.net', 'wasm-media-encoders-0.7.0\0']) expect(shipped).toContain(words);
  });
});
