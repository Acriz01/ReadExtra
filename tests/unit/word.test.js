import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { bullet, Counter, formatNumber } from '../../app/src/book/word/numbers.js'

test('numbers of automatic lists in Chinese', () => {
    assert.deepEqual([1, 10, 12, 20, 105, 110, 1001].map(n => formatNumber(n, 'taiwaneseCountingThousand')), ['一', '十', '十二', '二十', '一百零五', '一百一十', '一千零一'])
    assert.deepEqual([1, 12].map(n => formatNumber(n, 'ideographLegalTraditional')), ['壹', '壹拾貳'])
    assert.deepEqual([1, 11].map(n => formatNumber(n, 'ideographTraditional')), ['甲', '甲'])
    assert.deepEqual([4, 27].map(n => [formatNumber(n, 'upperRoman'), formatNumber(n, 'lowerLetter')]), [['IV', 'd'], ['XXVII', 'aa']])
    assert.equal(bullet('\uf06c', 'Wingdings'), '●')
})
test('lists count on, start again under a new item, and can share their count', () => {
    const levels = [{ start: 1, format: 'taiwaneseCountingThousand', text: '%1、' }, { start: 1, format: 'decimal', text: '%2.' }, { start: 1, format: 'decimal', text: '%1-%2-%3', legal: true }]
    const counter = new Counter(new Map([[1, { shared: 'a', levels }], [2, { shared: 'a', levels }], [3, { shared: 'a', levels, from: { 0: 1 } }]]))
    assert.deepEqual([[1, 0], [1, 1], [1, 1], [1, 0], [1, 1], [1, 2], [2, 0], [3, 0]].map(([id, level]) => counter.next(id, level)), ['一、', '1.', '2.', '二、', '1.', '2-1-1', '三、', '一、'])
    assert.equal(counter.next(9, 0), '')
})

test('no address with a single letter: Windows takes it for a drive', () => {
    const files = readdirSync(new URL('../../app/src/', import.meta.url), { recursive: true }).filter(f => /\.js$/.test(f))
    assert.ok(files.length > 40)
    for (const file of files) assert.doesNotMatch(readFileSync(new URL('../../app/src/' + file.replaceAll('\\', '/'), import.meta.url), 'utf8'), /['"`][a-z]:\/\//i, file)
})

test('a parent item restarts subitems at the Word list override', () => {
    const levels = [{ start: 1, format: 'decimal', text: '%1' }, { start: 1, format: 'decimal', text: '%1.%2' }]
    const counter = new Counter(new Map([[1, { shared: 'x', levels, from: { 0: 5, 1: 3 } }]]))
    assert.deepEqual([0, 1, 1, 0, 1].map(i => counter.next(1, i)), ['5', '5.3', '5.4', '6', '6.3'])
    const nested = new Counter(counter.lists)
    assert.equal(nested.next(1, 1), '5.3')
    assert.equal(formatNumber(0, 'ideographTraditional'), '0')
})
