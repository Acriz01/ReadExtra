import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeScan, newBooks } from '../../app/src/library/merge.js'
import { searchBooks } from '../../app/src/library/search.js'
import { parseFileName } from '../../app/src/library/files.js'
import { fold } from '../../app/src/text/normalize.js'

const root = ok => [{ path: 'G:\\書', ok }]
const file = (p, s = 100, m = 1) => ({ p, s, m })
const start = () => mergeScan([], { roots: root(true), files: [
    file('G:\\書\\《云海漫游手册》作者：张三.txt', 100, 1),
    file('G:\\書\\奇幻\\三體 死神永生.epub', 200, 2),
    file('G:\\書\\notes.docx', 5, 3),
] }).books

test('new files appear without asking, other files are ignored', () => {
    const books = start()
    assert.equal(books.length, 2)
    const next = mergeScan(books, { roots: root(true), files: [
        ...books.map(b => file(b.p, b.s, b.m)), file('G:\\書\\新書.pdf', 9, 9)] })
    assert.equal(next.added.length, 1)
    assert.equal(next.books.length, 3)
    assert.equal(next.removed.length, 0)
})
test('deleted files disappear', () => {
    const books = start()
    const next = mergeScan(books, { roots: root(true), files: [file(books[0].p, books[0].s, books[0].m)] })
    assert.deepEqual(next.removed.map(b => b.id), [books[1].id])
    assert.equal(next.books.length, 1)
})
test('an unreadable folder hides its books but keeps them', () => {
    const books = start()
    const away = mergeScan(books, { roots: root(false), files: [] })
    assert.equal(away.removed.length, 0)
    assert.ok(away.books.every(b => b.away))
    const back = mergeScan(away.books, { roots: root(true), files: books.map(b => file(b.p, b.s, b.m)) })
    assert.deepEqual(back.books.map(b => b.id).sort(), books.map(b => b.id).sort())
    assert.ok(back.books.every(b => !b.away))
})
test('a moved or renamed file keeps its identity', () => {
    const books = start()
    const next = mergeScan(books, { roots: root(true), files: [
        file('G:\\書\\科幻\\三體 死神永生.epub', 200, 77), file('G:\\書\\改名.txt', 100, 1)] })
    assert.equal(next.added.length, 0)
    assert.equal(next.removed.length, 0)
    assert.deepEqual(next.books.map(b => b.id).sort(), books.map(b => b.id).sort())
})
test('nothing changed is reported as such', () => {
    const books = start()
    assert.equal(mergeScan(books, { roots: root(true), files: books.map(b => file(b.p, b.s, b.m)) }).changed, false)
})
test('books of a folder taken off the list are removed', () => {
    const books = start()
    assert.equal(mergeScan(books, { roots: [], files: [] }).books.length, 0)
})

test('new books are known at once, but one that may have been moved here waits for all folders', () => {
    const books = start()
    const list = newBooks(books, [file('E:\\新書.epub', 300, 1), file('E:\\三體 死神永生.epub', 200, 2), file('E:\\a.jpg', 5, 1), file(books[0].p, 100, 1)])
    assert.deepEqual(list.map(b => b.t), ['新書'])
})
const find = (books, q) => searchBooks(books, q).map(b => b.t)
test('search: partial, both scripts, any order, author, gaps', () => {
    const books = start()
    assert.deepEqual(find(books, '雲海'), ['云海漫游手册'])
    assert.deepEqual(find(books, '漫遊'), ['云海漫游手册'])
    assert.deepEqual(find(books, '三体'), ['三體 死神永生'])
    assert.deepEqual(find(books, '永生 三体'), ['三體 死神永生'])
    assert.deepEqual(find(books, '張三'), ['云海漫游手册'])
    assert.deepEqual(find(books, '雲漫手'), ['云海漫游手册'])
    assert.deepEqual(find(books, '三體死神'), ['三體 死神永生'])
    assert.deepEqual(find(books, 'ＥＰＵＢ不存在'), [])
    assert.equal(find(books, '  ').length, 2)
})
test('folding keeps the length', () => {
    for (const s of ['臺灣的後裡', 'ＡＢＣ　ａ', 'İstanbul', '𠀀字']) assert.equal(fold(s).length, s.length)
})
test('file names', () => {
    assert.deepEqual(parseFileName('/a/《雲海》作者：張三.txt'), { title: '雲海', author: '張三' })
    assert.deepEqual(parseFileName('/a/雲海 作者：張三.txt'), { title: '雲海', author: '張三' })
    assert.deepEqual(parseFileName('/a/《雲海》(張三).txt'), { title: '雲海', author: '張三' })
    assert.deepEqual(parseFileName('/a/《雲海》第1-300章.txt'), { title: '雲海', author: '' })
    assert.deepEqual(parseFileName('/a/some_book.v2.epub'), { title: 'some book.v2', author: '' })
})
test('names of download sites are not part of the title', () => {
    const cases = {
        '雨夜书店 (张三) (z-library.sk, 1lib.sk, z-lib.sk).txt': ['雨夜书店', '张三'],
        '套书（14本套装）（全新呈现。） (李四) (z-library.sk, 1lib.sk, z-lib.sk).azw3': ['套书（14本套装）（全新呈现。）', '李四'],
        '深海来信（第12版） (约翰·史密斯,玛丽·史密斯) (z-library.sk, 1lib.sk, z-lib.sk).mobi': ['深海来信（第12版）', '约翰·史密斯、玛丽·史密斯'],
        'Night Train (Jane Doe) (Z-Library).epub': ['Night Train', 'Jane Doe'],
        'Desert [www.example.com].txt': ['Desert', ''],
        "Lighthouses -- Jane Doe -- 2015 -- Anna’s Archive.pdf": ['Lighthouses', 'Jane Doe'],
        '論文 (修訂版).pdf': ['論文 (修訂版)', ''],
        'Node.js 入門 (第2版).pdf': ['Node.js 入門 (第2版)', ''],
    }
    for (const [name, [title, author]] of Object.entries(cases)) assert.deepEqual(parseFileName('/b/' + name), { title, author }, name)
})
