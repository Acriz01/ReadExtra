// Fetches the translation packs that come with the app into app/packs: Chinese
// to English, English to Chinese (both ways of writing) and Japanese to English,
// which the app joins to Japanese to Chinese. They are Mozilla's
// models for Firefox (MPL-2.0) and too large for the source code.
//   npm run packs            from Mozilla's public store
//   npm run packs -- <dir>   from unpacked files in a folder, found by checksum
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import path from 'node:path'

const REGISTRY = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json'
const PLACES = { model: 'model', lex: 'lexicalShortlist', vocab: 'vocab', srcvocab: 'srcVocab', trgvocab: 'trgVocab' }
// checksums of the unpacked files, as published in the list that Firefox uses
const PACKS = [
    { from: 'en', to: 'zh-Hant', version: '3.0', files: {
        model: '559ab90d723a58c1f1e2ab7cc12137bc667af5ba3e325e3eb30b5cdc930db520', lex: 'd891404d1436a7334df12539fe30a26f9e9f2b80bd42fdb8b5f8849e8a1e942b',
        srcvocab: '2266df70492162a249ab1c0154f929bd6098b246544c666c1a0d5a24dde7d2ea', trgvocab: '22b91a4436d70b91ab8777c677252ab5fae2bc284d71f977df5206c110e3444c' } },
    { from: 'zh-Hans', to: 'en', version: '3.1', files: {
        model: '5cd149601802fc8a18124a1c1306144dbbedc058630c4ddb2d53aa76fa9c7c06', lex: '8524dd4c93ffd7f0ae7be32f77a7c14fea7cdbbebe34ea6ad0ec368d5ddd8b13',
        vocab: 'dff594318ab7d8b7b60b844ab98ebe6b932ae8045fab15235404c787715965b3' } },
    { from: 'ja', to: 'en', version: '3.0', files: {
        model: '3a603e20bfe1be86071913f9e23ab5129075bc0a8490151020ac4821e4f17302', lex: '525f412f0d210536c2933c78ae395fa0bf2b5ee6cc5dda61ebc2e79410ebaee4',
        vocab: '5cb217758bae05877bb3f0c2f612e4e7c1e4cb03c10db11f4a47098d7ae62919' } },
]
const out = 'app/packs', hash = data => createHash('sha256').update(data).digest('hex')
const [folder] = process.argv.slice(2)
const local = new Map()
if (folder) for (const name of await readdir(folder)) {
    const data = await readFile(path.join(folder, name)).catch(() => null)
    if (data) local.set(hash(data), data)
}
let registry
const fetched = async url => { const response = await fetch(url); if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`); return Buffer.from(await response.arrayBuffer()) }
const get = async (pack, type) => {
    if (local.has(pack.files[type])) return local.get(pack.files[type])
    registry ??= JSON.parse(await fetched(REGISTRY))
    const model = Object.values(registry.models).flat().find(m => m.files.model?.uncompressedHash === pack.files.model)
    if (!model) throw new Error(`${pack.from} → ${pack.to} is no longer in the list`)
    return gunzipSync(await fetched(`${registry.baseUrl}/${model.files[PLACES[type]].path}`))
}
await mkdir(out, { recursive: true })
const list = []
for (const pack of PACKS) {
    const files = []
    let size = 0
    for (const [type, sum] of Object.entries(pack.files)) {
        const name = `${sum.slice(0, 24)}.bin`
        let packed = await readFile(path.join(out, name)).catch(() => null)
        if (!packed || hash(gunzipSync(packed)) !== sum) {
            const data = await get(pack, type)
            if (hash(data) !== sum) throw new Error(`${pack.from} → ${pack.to} ${type}: wrong checksum`)
            packed = gzipSync(data, { level: 9 })
            await writeFile(path.join(out, name), packed)
        }
        files.push({ type, name })
        size += packed.length
    }
    list.push({ from: pack.from, to: pack.to, version: pack.version, size, files })
    console.log(`${pack.from} → ${pack.to}: ${(size / 1048576).toFixed(1)} MB`)
}
await writeFile(path.join(out, 'packs.json'), JSON.stringify(list))
