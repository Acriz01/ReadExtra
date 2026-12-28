import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import * as zlib from 'node:zlib'
import { decompress } from 'fzstd'

// checksums of the unpacked files, as published in the list that Firefox uses
export const PACKS = [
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

export const hash = bytes => createHash('sha256').update(bytes).digest('hex')
export const unpack = data => data[0] === 0x28 ? decompress(data) : zlib.gunzipSync(data)

// Quantised weights favour filtered DEFLATE. The smaller tables benefit from
// Zstandard, already understood by the translation worker. Older Node uses gzip.
export const compress = (type, bytes) => {
    if (type === 'model') return zlib.gzipSync(bytes, { level: 9, memLevel: 9, strategy: zlib.constants.Z_FILTERED })
    const gzip = zlib.gzipSync(bytes, { level: 9 })
    if (!zlib.zstdCompressSync) return gzip
    const zstd = zlib.zstdCompressSync(bytes, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 18 } })
    return zstd.length < gzip.length ? zstd : gzip
}

// Copy only pinned files. An interrupted download or a stale pack must never
// silently turn a release into a build without offline translation.
export async function copyPacks(out, required, folder = 'app/packs') {
    await mkdir(out, { recursive: true })
    const manifest = await readFile(folder + '/packs.json', 'utf8').catch(error => {
        if (error.code !== 'ENOENT' || required) throw new Error('Run npm run packs before packaging', { cause: error })
        console.warn('No built-in translation packs in this development build')
        return null
    })
    const list = []
    if (manifest !== null) {
        const source = JSON.parse(manifest)
        for (const { from, to, version, files } of PACKS) {
            const pack = source.find(p => p.from === from && p.to === to && p.version === version)
            const entry = { from, to, version, size: 0, files: [] }
            for (const [type, sum] of Object.entries(files)) {
                const name = sum.slice(0, 24) + '.bin'
                if (!pack?.files.some(f => f.name === name && f.type === type)) throw new Error('Incomplete pack: ' + name + '. Run npm run packs')
                const bytes = await readFile(folder + '/' + name)
                if (required && hash(unpack(bytes)) !== sum) throw new Error('Wrong checksum: ' + name)
                await writeFile(out + '/' + name, bytes)
                entry.files.push({ type, name })
                entry.size += bytes.length
            }
            list.push(entry)
        }
    }
    await writeFile(out + '/packs.json', JSON.stringify(list))
}
