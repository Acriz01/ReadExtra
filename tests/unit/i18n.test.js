import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const src = new URL('../../app/src/', import.meta.url)
const load = name => JSON.parse(readFileSync(new URL(`i18n/${name}.json`, src)))
const [hant, hans, ...others] = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko', 'de', 'fr', 'es'].map(load)
const code = readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js')).map(f => readFileSync(new URL(f.replaceAll('\\', '/'), src), 'utf8')).join('\n')

test('all languages have the same texts and placeholders', () => {
    for (const other of [hans, ...others]) {
        assert.deepEqual(Object.keys(other), Object.keys(hant))
        for (const [key, text] of Object.entries(hant))
            assert.deepEqual((other[key].match(/\{\w+\}/g) ?? []).sort(), (text.match(/\{\w+\}/g) ?? []).sort(), key)
    }
})
test('every text used in the code exists', () => {
    const used = new Set([...code.matchAll(/\bt\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].flatMap(([, args]) => [...args.matchAll(/'([a-z]+(?:\.[a-z]+)*)'/g)].map(m => m[1])))
    const missing = [...used].filter(key => !(key in hant) && !['bookmarks', 'mac', 'grid', 'reading', 'read', 'android', 'local', 'sync'].includes(key))
    assert.deepEqual(missing, [])
})
test('every text is used', () => {
    const unused = Object.keys(hant).filter(key => !code.includes(`'${key}'`) && !code.includes(`'${key.replace(/[^.]+$/, '')}'`) && !key.endsWith('.one') )
    assert.deepEqual(unused, [])
})
test('Simplified texts contain no Traditional leftovers', () => {
    const wrong = Object.entries(hans).filter(([, text]) => /[書選擇檔資設體頁閱讀這裡個開關與為會還沒應該國語聲]/.test(text))
    assert.deepEqual(wrong, [])
})
test('names of files do not tie a way of writing to a place', () => {
    const root = new URL('../../', import.meta.url)
    const files = ['app/src', 'docs', 'plugins', 'android/res', 'assets'].flatMap(dir => readdirSync(new URL(dir, root), { recursive: true })).concat(readdirSync(root))
    assert.deepEqual(files.filter(name => /(^|[-_.])(zh[-_]?r?)?(tw|cn|hk)([-_./]|$)/i.test(name)), [])
})

test('every style has a name in every language and a small picture', () => {
    const styles = [...readFileSync(new URL('../../app/src/ui/settings.js', import.meta.url), 'utf8').match(/export const STYLES = \[([^\]]+)\]/)[1].matchAll(/'(\w+)'/g)].map(m => m[1])
    assert.ok(styles.length >= 38)
    const src = new URL('../../app/src/', import.meta.url)
    const html = readFileSync(new URL('index.html', src), 'utf8')
    const css = [...html.matchAll(/href="([^"]+\.css)"/g)].map(([, file]) => readFileSync(new URL(file, src), 'utf8')).join('\n')
    for (const style of styles) assert.ok(css.includes(`.view-${style} `), style)
    for (const code of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko', 'de', 'fr', 'es']) {
        const words = JSON.parse(readFileSync(new URL(`../../app/src/i18n/${code}.json`, import.meta.url), 'utf8'))
        const names = styles.map(style => words[`style.${style}`])
        assert.ok(names.every(Boolean), code)
        assert.equal(new Set(names).size, names.length, code)
    }
})
