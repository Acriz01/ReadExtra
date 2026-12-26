// Bundles the shared interface into app/dist. Every platform ships that folder.
import { build } from 'esbuild'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'

const out = 'app/dist'
// the Google sign-in needs an ID that belongs to the app; see docs/GOOGLE-DRIVE.md
const google = await readFile('google.json', 'utf8').then(JSON.parse).catch(() => null)
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
await build({
    entryPoints: ['app/src/main.js'], outdir: out, bundle: true, splitting: true, format: 'esm',
    target: ['chrome100'], minify: !process.argv.includes('--dev'), loader: { '.svg': 'text' },
    external: ['module', 'fs', 'path', 'url'], define: { __GOOGLE__: JSON.stringify(google) }, legalComments: 'none', chunkNames: 'chunks/[name]-[hash]', logLevel: 'warning',
})
await cp('app/src/index.html', `${out}/index.html`)
await cp('app/src/styles.css', `${out}/styles.css`)
for (const name of ['looks', 'looks-more', 'looks-art', 'looks-studio']) await cp(`app/src/${name}.css`, `${out}/${name}.css`)
await cp('app/src/textures', `${out}/textures`, { recursive: true })
await cp('assets/icon-64.png', `${out}/icon.png`)
await cp('THIRD-PARTY.txt', `${out}/THIRD-PARTY.txt`)
await cp('LICENSE', `${out}/LICENSE.txt`)

// PDF.js fetches these when a document needs them
const pdf = 'node_modules/pdfjs-dist'
await mkdir(`${out}/pdfjs`, { recursive: true })
await build({
    entryPoints: [`${pdf}/legacy/build/pdf.worker.mjs`], outfile: `${out}/pdfjs/pdf.worker.mjs`,
    bundle: false, minify: true, format: 'esm', target: ['chrome100'], legalComments: 'none',
})
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) await cp(`${pdf}/${dir}`, `${out}/pdfjs/${dir}`, { recursive: true })

// the translation engine: Mozilla's loader followed by our worker
await mkdir(`${out}/mt`, { recursive: true })
await build({
    entryPoints: ['app/src/translate/worker.js'], outfile: `${out}/mt/worker.js`, bundle: true, format: 'iife', target: ['chrome100'],
    minify: true, legalComments: 'none', banner: { js: await readFile('app/vendor/bergamot/bergamot-translator.js', 'utf8') },
})
await cp('app/vendor/bergamot/bergamot-translator.wasm', `${out}/mt/engine.wasm`)
// the packs that come with the app; without them everything is downloaded when it is needed
await cp('app/packs', `${out}/mt/packs`, { recursive: true }).catch(async () => {
    console.warn('no translation packs in app/packs; "npm run packs" fetches them')
    await mkdir(`${out}/mt/packs`, { recursive: true })
    await writeFile(`${out}/mt/packs/packs.json`, '[]')
})
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
await writeFile(`${out}/version.txt`, version)
console.log(`app/dist ready (${version})`)
