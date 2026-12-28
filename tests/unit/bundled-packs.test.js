import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { compress, copyPacks, hash, unpack } from '../../scripts/bundled-packs.mjs'

test('both model weights and vocabulary survive the worker codecs byte for byte', () => {
    const data = Buffer.from('春の図書館。Library. 圖書館。'.repeat(4000))
    for (const type of ['model', 'lex', 'srcvocab', 'trgvocab', 'vocab'])
        assert.equal(hash(unpack(compress(type, data))), hash(data))
})

test('only a development build can omit the preinstalled packs', async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'readextra-packs-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const out = path.join(dir, 'built')
    await assert.rejects(copyPacks(out, true, dir), /npm run packs/)
    await copyPacks(out, false, dir)
    assert.deepEqual(JSON.parse(await readFile(path.join(out, 'packs.json'), 'utf8')), [])
    await writeFile(path.join(dir, 'packs.json'), '[]')
    await assert.rejects(copyPacks(out, true, dir), /Incomplete pack/)
})
