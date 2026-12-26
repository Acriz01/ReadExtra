import test from 'node:test'
import assert from 'node:assert/strict'
import { searchBooks, filterBooks, searchFolders } from '../../app/src/library/search.js'
import { mergeScan } from '../../app/src/library/merge.js'

const books = [
    { p: '/books/novels/old/one.epub', f: 'EPUB', t: '三國演義', a: '羅貫中', id: 'a' },
    { p: '/books/novels/two.pdf', f: 'PDF', t: '三演', a: '甲', id: 'b' },
    { p: '/books/novels2/three.epub', f: 'EPUB', t: '三演', a: '乙', id: 'c' },
]
test('folder and format intersect before exact and loose searches', () => {
    const result = filterBooks(books, { folder: '/books/novels', format: 'EPUB' })
    for (const q of ['', '三演', '三国', '罗贯中', 'one']) assert.deepEqual(searchBooks(result, q), [books[0]])
    assert.deepEqual(filterBooks(books, { folder: '/books/novels' }), books.slice(0, 2))
    assert.deepEqual(filterBooks(books, { format: 'PDF' }), [books[1]])
    assert.deepEqual(filterBooks(books, { folder: '/books/novels2', format: 'PDF' }), [])
})
test('folder choices include intermediate paths, not ancestors outside the library', () => {
    assert.deepEqual(searchFolders(books, ['/books', '/empty'], 'en'), ['/books', '/books/novels', '/books/novels/old', '/books/novels2', '/empty'])
    const root = 'G:\\', folder = root + '書'
    const win = [{ p: folder + '\\小說\\a.txt', f: 'TXT' }]
    assert.deepEqual(searchFolders(win, [root], 'zh-Hant'), [root, folder, folder + '\\小說'])
    assert.deepEqual(filterBooks(win, { folder: root, format: 'TXT' }), win)
    assert.deepEqual(searchFolders(win, [folder], 'zh-Hant'), [folder, folder + '\\小說'])
})
test('failed subfolder and file scans keep identities without hiding unrelated deletions', () => {
    const roots = [{ path: '/books', ok: true, unreadable: ['/books/novels/old', books[1].p] }]
    const partial = mergeScan(books, { roots, files: [] })
    assert.deepEqual(partial.removed.map(b => b.id), ['c'])
    assert.deepEqual(partial.books.map(b => b.away), [true, true])
    const back = mergeScan(partial.books, { roots: [{ path: '/books', ok: true }], files: books.slice(0, 2).map(({ p }, s) => ({ p, s: s + 1, m: 2 })) })
    assert.deepEqual(back.books.map(b => b.id), ['a', 'b'])
    assert.ok(back.books.every(b => !b.away))
})

test('desktop reports partial folder errors instead of dropping unreadable books', async t => {
    const { Backend } = await import('../../desktop/backend.cjs')
    const { default: fs } = await import('node:fs/promises')
    const { default: path } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'rx-scan-'))
    const backend = new Backend({ dataDir, appDir: dataDir })
    t.after(() => fs.rm(dataDir, { recursive: true, force: true }))
    const shelf = path.join(dataDir, 'books')
    const blocked = path.join(shelf, 'blocked')
    const file = path.join(shelf, 'unreadable.epub')
    await fs.mkdir(blocked, { recursive: true })
    await fs.writeFile(file, 'sample')
    await fs.writeFile(path.join(shelf, 'available.txt'), 'sample')
    const { readdir, stat } = fs
    t.mock.method(fs, 'readdir', async (p, options) => {
        if (p === blocked) throw new Error('unavailable')
        return readdir(p, options)
    })
    t.mock.method(fs, 'stat', async p => {
        if (p === file) throw new Error('unavailable')
        return stat(p)
    })
    const scan = await backend.scan([shelf])
    assert.equal(scan.roots[0].ok, true)
    assert.deepEqual(scan.roots[0].unreadable.sort(), [blocked, file].sort())
    assert.equal(scan.files.length, 1)
})
