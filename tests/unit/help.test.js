import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TOPICS } from '../../app/src/help/topics.js'

const src = new URL('../../app/src/', import.meta.url)
const load = name => JSON.parse(readFileSync(new URL(name, src)))
const languages = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko', 'de', 'fr', 'es']
const ids = TOPICS.flatMap(({ items }) => items.map(({ id }) => id))
const names = text => [...text.matchAll(/\[([\w.]+)\]/g)].map(m => m[1])

test('the guide is complete in every language', () => {
    const first = load('help/zh-Hant.json'), texts = load('i18n/zh-Hant.json')
    for (const { group } of TOPICS) assert.ok(texts['help.' + group], group)
    for (const code of languages) {
        const help = load(`help/${code}.json`)
        assert.deepEqual(Object.keys(help).sort(), [...ids].sort(), code)
        for (const id of ids) {
            const { title, keys, body, desktop = [], android = [] } = help[id]
            assert.ok(title && keys && body.length, `${code} ${id}`)
            for (const line of [...body, ...desktop, ...android]) for (const name of names(line)) assert.ok(texts[name], `${code} ${id}: ${name}`)
            // the same buttons are named, and the same kinds of device spoken of
            const all = entry => names([...entry.body, ...entry.desktop ?? [], ...entry.android ?? []].join(' ')).sort()
            assert.deepEqual(all(help[id]), all(first[id]), `${code} ${id}`)
            assert.deepEqual([!!help[id].desktop, !!help[id].android], [!!first[id].desktop, !!first[id].android], `${code} ${id}`)
        }
    }
})
test('Simplified guide contains no Traditional leftovers', () => {
    assert.doesNotMatch(JSON.stringify(load('help/zh-Hans.json')), /[書選擇檔資設體頁閱讀這裡個開關與為會還沒應該國語聲「」]/)
})
