/// <reference types="vitest/config" />
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

/** Larger files are cached when they are first used instead. */
const PRECACHE_LIMIT = 1_500_000
/** Only some people ever need the MP3 encoder, so it is kept from its first use on, and not fetched for everybody. */
const WHEN_ASKED = /\/mp3-[\w-]+\.wasm$/

/**
 * Writes the list of built files into sw.js, so a new version is downloaded whole before any of it
 * is used, lazily loaded editors included. The list also makes sw.js differ for every build, which is
 * how browsers notice an update.
 */
function precache(): Plugin {
  return {
    name: 'stagewrite-precache',
    apply: 'build',
    writeBundle(options, bundle) {
      if (!options.dir) return
      const files = Object.values(bundle)
        .filter((f) => f.fileName.startsWith('assets/') && !/\.(woff|map)$|(latin-ext|vietnamese|cyrillic|greek).*\.woff2$/.test(f.fileName) && !WHEN_ASKED.test(f.fileName))
        .filter((f) => (f.type === 'chunk' ? f.code.length : f.source.length) < PRECACHE_LIMIT)
        .map((f) => f.fileName)
        .sort()
      const later = Object.keys(bundle).filter((f) => WHEN_ASKED.test(f))
      const hash = createHash('sha256').update(files.join())
      for (const f of ['index.html', 'theme-init.js', 'redirect.js', 'manifest.webmanifest', 'favicon.svg']) hash.update(readFileSync(join(options.dir, f)))
      const path = join(options.dir, 'sw.js')
      writeFileSync(path, readFileSync(path, 'utf8').replace("'dev'", `'${hash.digest('hex').slice(0, 10)}'`).replace('[/* built files */]', JSON.stringify(files)).replace('[/* files for when they are asked for */]', JSON.stringify(later)))
    },
  }
}

// Relative base so the build works on GitHub Pages under /<repo>/ and at a domain root.
export default defineConfig({
  base: './',
  plugins: [react(), precache()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'] },
})
