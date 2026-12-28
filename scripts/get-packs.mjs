// Fetches the translation packs that come with the app into app/packs: Chinese
// to English, English to Chinese (both ways of writing) and Japanese to English,
// which the app joins to Japanese to Chinese. They are Mozilla's
// models for Firefox (MPL-2.0) and too large for the source code.
//   npm run packs            from Mozilla's public store
//   npm run packs -- <dir>   from unpacked files in a folder, found by checksum
import { PACKS, hash, unpack, compress } from './bundled-packs.mjs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import path from 'node:path'

const REGISTRY = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json'
const PLACES = { model: 'model', lex: 'lexicalShortlist', vocab: 'vocab', srcvocab: 'srcVocab', trgvocab: 'trgVocab' }
const out = 'app/packs'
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
        let data
        try { data = unpack(await readFile(path.join(out, name))) }
        catch { /* missing or incomplete local copy */ }
        if (!data || hash(data) !== sum) data = await get(pack, type)
        if (hash(data) !== sum) throw new Error(name + ': wrong checksum')
        const packed = compress(type, data)
        if (hash(unpack(packed)) !== sum) throw new Error(name + ': round trip failed')
        await writeFile(path.join(out, name), packed)
        files.push({ type, name })
        size += packed.length
    }
    list.push({ from: pack.from, to: pack.to, version: pack.version, size, files })
    console.log(`${pack.from} → ${pack.to}: ${(size / 1048576).toFixed(1)} MiB`)
}
await writeFile(path.join(out, 'packs.json'), JSON.stringify(list))
