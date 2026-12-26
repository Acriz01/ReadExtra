// No external book collection needed. As with e2e.mjs, set ELECTRON to the runtime.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { launch } from './run.mjs'
import { makeEpub } from './make-epub.mjs'

const root = mkdtempSync(path.join(tmpdir(), 'rx-filter-'))
const novels = path.join(root, '小說'), nested = path.join(novels, '古典'), other = path.join(root, '小說集')
const empty = mkdtempSync(path.join(tmpdir(), 'rx-empty-'))
mkdirSync(nested, { recursive: true })
mkdirSync(other)
makeEpub(path.join(nested, '紅樓夢.epub'), { title: '紅樓夢', pages: ['<p>第一回</p>'] })
makeEpub(path.join(other, '紅樓別冊.epub'), { title: '紅樓別冊', pages: ['<p>別冊</p>'] })
writeFileSync(path.join(novels, '紅樓筆記.txt'), '書中的人物與故事。')
const { app, page, data } = await launch({ folders: [root, empty], settings: { language: 'zh-Hant', style: 'plain' } })
try {
    await page.waitForFunction(() => readextra.store.books.length === 3 && readextra.store.books.every(b => b.iv))
    const titles = () => page.evaluate(() => readextra.library.content.books.map(b => b.t))
    const filter = async (folder, format) => {
        await page.click('.book-search .filter-toggle')
        await page.selectOption('.search-filters [name=folder]', folder)
        await page.selectOption('.search-filters [name=format]', format)
        await page.click('.search-filters [type=submit]')
    }
    await page.fill('.book-search input', '红楼')
    await filter(novels, 'EPUB')
    assert.deepEqual(await titles(), ['紅樓夢'])
    await page.click('.filter-chip:last-child')
    assert.equal((await titles()).length, 2)
    await page.click('.filter-toggle')
    await page.click('.search-filters .actions button:first-child')
    assert.equal(await page.inputValue('.book-search input'), '红楼')
    assert.equal((await titles()).length, 3)
    await page.click('.clear-query')
    await filter(other, 'TXT')
    assert.equal((await titles()).length, 0)
    await page.keyboard.press('Escape')
    assert.equal((await titles()).length, 3)
    await filter(novels, 'TXT')
    assert.deepEqual(await titles(), ['紅樓筆記'])
    await page.evaluate(() => readextra.library.go({ view: 'all' }))
    assert.equal(await page.locator('.filter-chip').count(), 0)
    await page.evaluate(() => readextra.library.openSettings())
    assert.equal(await page.locator('.sheet').getByText('介面風格').count(), 0)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.nav-group').getByText('介面風格').count(), 1)
    await page.evaluate(path => { readextra.store.removeFolder(path); readextra.store.flush() }, empty)
    const saved = JSON.parse(readFileSync(path.join(data, 'library', 'library.json'), 'utf8'))
    assert.deepEqual(saved.folders, [root])
    await page.evaluate(async nested => {
        const { store } = readextra
        await store.addFolders([nested, nested])
        store.hideFolder(nested, true)
    }, nested)
    await page.fill('.book-search input', '红楼')
    assert.ok(!(await titles()).includes('紅樓夢'))
    await page.click('.filter-toggle')
    assert.ok(!(await page.locator('[name=folder] option').evaluateAll(els => els.map(e => e.value))).includes(nested))
    await page.keyboard.press('Escape')
    const afterUndo = await page.evaluate(nested => {
        const { store, library } = readextra
        store.hideFolder(nested, false)
        library.go({ view: 'folder', path: nested })
        library.up()
        const duplicateCount = store.folders.filter(p => p === nested).length
        const undo = store.removeFolder(nested)
        const id = store.books.find(b => b.f === 'TXT').id
        store.setState(id, { at: 'recent', f: .2 })
        undo()
        return [duplicateCount, library.route.view, store.state(id).at]
    }, nested)
    assert.deepEqual(afterUndo, [1, 'folders', 'recent'])
    console.log('✓ hidden folders, nested roots, duplicate additions and undo')
    console.log('✓ keyword, subfolder, format, clearing, navigation, settings and empty folder persistence')
} finally { await app.close() }
