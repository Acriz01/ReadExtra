// Checks the promises ReadExtra makes, in the real desktop app.
// Usage: ELECTRON=/path/to/electron BOOKS=/folder/with/test/books node tests/e2e.mjs
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { launch } from './run.mjs'
import { makeEpub } from './make-epub.mjs'

const root = path.join(mkdtempSync(path.join(tmpdir(), 'rx-books-')), '書庫')
cpSync(process.env.BOOKS, root, { recursive: true })
let passed = 0
const only = process.argv[2]
const check = async (name, run) => {
    if (only && !name.includes(only)) return
    try { await run(); passed++; console.log('✓', name) }
    catch (error) { process.exitCode = 1; console.log('✗', name, '\n   ', String(error.stack ?? error).split('\n').slice(0, 6).join('\n    ')) }
}
let { app, page, log, data } = await launch({ folders: [root] })
const titles = () => page.evaluate(() => readextra.store.visible.map(b => b.t))
const wait = ms => page.waitForTimeout(ms)
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 })
const open = async title => {
    await page.evaluate(t => { readextra.reader.close(); readextra.library.openBook(readextra.store.books.find(b => b.t === t)) }, title)
    await until(() => readextra.reader.viewer?.location && !readextra.reader.el.classList.contains('loading'))
    await wait(300)
}
const where = () => page.evaluate(() => readextra.reader.viewer.location)
await until(() => readextra.store.books.length >= 14 && readextra.store.books.every(b => b.iv))

await check('a new book appears by itself, without any dialog', async () => {
    cpSync(path.join(root, '小說/深海來信.epub'), path.join(root, '小說/科幻/剛放進來的書.epub'))
    await until(() => readextra.store.books.some(b => b.p.includes('剛放進來的書')))
    assert.equal(await page.locator('.scrim').count(), 0)
})
await check('a deleted book disappears by itself, with its progress', async () => {
    const id = await page.evaluate(() => { const b = readextra.store.books.find(b => b.p.includes('剛放進來的書')); readextra.store.setState(b.id, { at: 'x', f: .5, last: 1 }); return b.id })
    rmSync(path.join(root, '小說/科幻/剛放進來的書.epub'))
    await until(id => !readextra.store.get(id) && !readextra.store.states[id], id)
    assert.equal(await page.locator('.scrim').count(), 0)
})
await check('F5 and the refresh button work when watching is not possible', async () => {
    await page.evaluate(() => rxDesktop.watch([]))
    writeFileSync(path.join(root, '手動.txt'), '第一章\n這是一本剛剛寫好的書。')
    await wait(1600)
    assert.ok(!(await titles()).includes('手動'))
    await page.keyboard.press('F5')
    await until(() => readextra.store.books.some(b => b.t === '手動'))
    rmSync(path.join(root, '手動.txt'))
    await page.click('.refresh')
    await until(() => !readextra.store.books.some(b => b.t === '手動'))
    await page.evaluate(() => rxDesktop.watch(readextra.store.folders))
})
await check('closing a book looks for new files (phones cannot watch folders)', async () => {
    await page.evaluate(() => rxDesktop.watch([]))
    await open('深海來信')
    cpSync(path.join(root, '小說/深海來信.epub'), path.join(root, '閱讀時加入.epub'))
    await wait(1600)
    await page.evaluate(() => readextra.reader.close())
    await until(() => readextra.store.books.some(b => b.p.includes('閱讀時加入')))
    rmSync(path.join(root, '閱讀時加入.epub'))
    await page.keyboard.press('F5')
    await until(() => !readextra.store.books.some(b => b.p.includes('閱讀時加入')))
    await page.evaluate(() => rxDesktop.watch(readextra.store.folders))
})
await check('pictures: a cover keeps its shape and stands in the middle, a click enlarges', async () => {
    const file = path.join(root, '圖片書.epub')
    const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600"><rect width="400" height="600" fill="#28507a"/><circle cx="200" cy="300" r="150" fill="#fff"/></svg>'
    makeEpub(file, { title: '圖片書', files: [['a.svg', picture]], pages: [
        '<div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" height="100%" viewBox="0 0 400 600" preserveAspectRatio="none"><image width="400" height="600" xlink:href="a.svg"/></svg></div>',
        `<p>${'一段文字。'.repeat(60)}</p><p><img src="a.svg"/></p>`] })
    await until(() => readextra.store.books.some(b => b.t === '圖片書' && b.iv))
    await open('圖片書')
    const { ratio, off } = await page.evaluate(() => {
        const { doc } = document.querySelector('foliate-view').renderer.getContents()[0], image = doc.querySelector('image'), m = image.getScreenCTM(), frame = doc.defaultView.frameElement.getBoundingClientRect()
        const middle = frame.left + m.e + m.a * 200, box = readextra.reader.page.getBoundingClientRect()
        return { ratio: m.a / m.d, off: Math.abs(middle - box.left - box.width / 2) }
    })
    assert.ok(Math.abs(ratio - 1) < 0.01, 'stretched: ' + ratio); assert.ok(off < 12, 'off centre by ' + off)
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0.9)); await wait(400)
    await page.frames().at(-1).locator('img').click()
    await until(() => document.querySelector('.image-view img')?.style.width)
    const width = () => page.evaluate(() => document.querySelector('.image-view img').getBoundingClientRect().width)
    const before = await width(); await page.click('.image-tools >> text=放大'); assert.ok(await width() > before * 1.4)
    await page.keyboard.press('Escape'); await wait(100)
    assert.equal(await page.locator('.image-view').count(), 0); assert.equal(await page.evaluate(() => readextra.reader.isOpen), true)
    await page.evaluate(() => readextra.reader.close()); rmSync(file); await until(() => !readextra.store.books.some(b => b.t === '圖片書'))
})
await check('deleting files: impossible until it is switched on, then it asks and the file is gone', async () => {
    const add = name => { const file = path.join(root, name); writeFileSync(file, '第一章\n準備刪掉的書。'); return file }
    const one = add('要刪的書甲.txt'), two = add('要刪的書乙.txt'), three = add('要刪的書丙.txt'), outside = path.join(path.dirname(root), '別處的書.txt')
    writeFileSync(outside, '不在書庫裡')
    await until(() => readextra.store.books.filter(b => b.t.startsWith('要刪的書')).length === 3)
    const menuOf = async t => { await page.evaluate(t => { const b = readextra.store.books.find(b => b.t === t); readextra.library.bookMenu(b, document.querySelector('.search')) }, t); const names = await page.locator('.menu .menu-item').allInnerTexts(); await page.keyboard.press('Escape'); return names.map(n => n.trim()) }
    assert.ok(!(await menuOf('要刪的書甲')).includes('刪除書檔'))
    assert.match(await page.evaluate(p => rxDesktop.deleteFiles([p], true).then(() => 'deleted', e => e.message), one), /turned off/)
    assert.ok(existsSync(one))
    // switching it on warns first, and saying no leaves it off
    await page.click('.nav-foot >> text=設定'); await page.click('.sheet >> text=進階')
    await page.click('.delete-switch .switch'); assert.match(await page.locator('.caution').last().innerText(), /真的刪掉資料夾裡的檔案/)
    await page.locator('.sheet').last().locator('text=取消').click(); await wait(100)
    assert.equal(await page.evaluate(() => readextra.store.settings.deleteFiles), false)
    assert.equal(await page.locator('.delete-switch .switch').getAttribute('aria-checked'), 'false')
    await page.click('.delete-switch .switch'); await page.click('text=我了解，開啟'); await wait(100)
    assert.equal(await page.evaluate(() => readextra.store.settings.deleteFiles), true)
    await page.keyboard.press('Escape'); await wait(100)
    assert.ok((await menuOf('要刪的書甲')).includes('刪除書檔'))
    // cancelling keeps the file
    await page.evaluate(() => { readextra.library.deleteFiles([readextra.store.books.find(b => b.t === '要刪的書甲').id]) }); await wait(100)
    await page.click('.sheet >> text=取消'); await wait(200); assert.ok(existsSync(one))
    const confirm = async () => { for (let i = 0; i < 2 && await page.locator('.btn.danger').count(); i++) { await page.locator('.btn.danger').last().click(); await wait(500) } }
    await page.evaluate(() => { readextra.library.deleteFiles([readextra.store.books.find(b => b.t === '要刪的書甲').id]) }); await wait(100); await confirm()
    await until(() => !readextra.store.books.some(b => b.t === '要刪的書甲')); assert.ok(!existsSync(one))
    // several at once, from the bar
    await page.evaluate(() => readextra.library.go({ view: 'all' }))
    await page.fill('.search input', '要刪的書'); await wait(100)
    for (const book of await page.locator('.book').all()) await book.click({ modifiers: ['Control'], position: { x: 30, y: 60 } })
    await page.click('.bar >> text=刪除書檔'); await wait(100); await confirm(); await until(() => !readextra.store.books.some(b => b.t.startsWith('要刪的書')))
    assert.ok(!existsSync(two) && !existsSync(three))
    await page.evaluate(() => readextra.library.clearSearch())
    // nothing outside the folders, and nothing that is not a book
    const answer = await page.evaluate(paths => rxDesktop.deleteFiles(paths, true), [outside, path.join(data, 'library/settings.json'), root])
    assert.deepEqual([answer.deleted.length, answer.failed.map(f => f.reason)], [0, ['refused', 'refused', 'refused']]); assert.ok(existsSync(outside))
    await page.evaluate(() => { readextra.store.set({ deleteFiles: false }); readextra.store.flush() })
    assert.match(await page.evaluate(p => rxDesktop.deleteFiles([p], true).then(() => 'deleted', e => e.message), outside), /turned off/)
})
await check('a started book shows how far it has been read', async () => {
    await page.evaluate(() => { const { store } = readextra; store.setState(store.books.find(b => b.t === '雨夜書店').id, { at: 'x', f: .374, last: Date.now() }); readextra.library.go({ view: 'reading' }) })
    await wait(200)
    const bar = page.locator('.book', { hasText: '雨夜書店' }).locator('.read-bar')
    assert.equal(await bar.getAttribute('aria-valuenow'), '37'); assert.equal(await bar.locator('.dot-text').getAttribute('aria-label'), '37%')
    const { part } = await bar.evaluate(el => ({ part: el.firstChild.getBoundingClientRect().width / el.getBoundingClientRect().width })); assert.ok(Math.abs(part - .374) < .02, String(part))
    await page.evaluate(() => { const { store } = readextra; store.clearProgress(store.books.find(b => b.t === '雨夜書店').id); readextra.library.go({ view: 'all' }) })
})
await check('styles: all can be chosen and are kept; the guide is found by typing', async () => {
    const styles = await page.evaluate(() => readextra.styles)
    assert.ok(styles.length >= 16)
    for (const style of [...styles.slice(1), styles[0]]) {
        await page.click('.nav-group >> text=介面風格'); assert.equal(await page.locator('.style-card').count(), styles.length); await page.click(`.style-card .view-${style}`)
        assert.equal(await page.evaluate(() => document.documentElement.dataset.style), style); assert.equal(await page.evaluate(() => readextra.store.settings.style), style)
        await page.keyboard.press('Escape')
        assert.equal(await page.evaluate(() => { const { scrollWidth, clientWidth } = document.querySelector('.shelf'); return scrollWidth - clientWidth }), 0, style)
        // only the two glass styles bend what lies behind them, and only liquid glass prints dots
        await wait(80)
        const { bent, dotted } = await page.evaluate(() => ({ bent: [...document.querySelectorAll('.side, .nav-group')].filter(el => /url\("?#glass-/.test(getComputedStyle(el).backdropFilter)).map(el => el.classList[0]), dotted: [...document.querySelectorAll('canvas')].some(c => c.checkVisibility({ opacityProperty: true })) }))
        assert.equal(bent.includes('side'), style === 'mac', style); assert.equal(bent.includes('nav-group'), style === 'glass', style)
        if (style === 'mac' || style === 'win7') assert.equal(dotted, false, style)
    }
    assert.ok(await page.evaluate(() => /url\("?#glass-/.test(getComputedStyle(document.querySelector('.nav-group')).backdropFilter)), 'the glass bends')
    await page.keyboard.press('F1')
    const find = async q => { await page.fill('.help input', q); await wait(60); return page.locator('.help summary').allInnerTexts() }
    assert.equal((await find('翻译'))[0], '翻譯外文書'); assert.equal((await find('delete'))[0], '真正刪除書檔'); assert.ok((await find('聽書')).includes('朗讀')); assert.ok((await find('夜間')).includes('更換介面風格'))
    await find('沒有這種東西'); assert.match(await page.locator('.help').innerText(), /找不到「沒有這種東西」/)
    await find('刪除書檔'); await page.locator('.help .go').first().click(); await wait(100); assert.equal(await page.locator('.delete-switch').count(), 1)
    await page.keyboard.press('Escape'); assert.equal(await page.locator('.scrim').count(), 0)
})
await check('an open list can be read in every style, light and dark', async () => {
    const poor = await page.evaluate(() => {
        const { style, appearance } = readextra.store.settings, poor = []
        const select = document.body.appendChild(document.createElement('select')), option = select.appendChild(document.createElement('option')); select.className = 'field'
        const rgb = colour => colour.match(/[\d.]+/g).map(Number)
        const light = colour => { const [r, g, b] = rgb(colour).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b }
        for (const name of readextra.styles) for (const look of ['light', 'dark']) {
            readextra.look(name, look)
            const { color, backgroundColor } = getComputedStyle(option), [a, b] = [light(color), light(backgroundColor)].sort((a, b) => b - a)
            // the system lays a see-through colour on white, whatever stands behind the list
            const solid = [backgroundColor, getComputedStyle(select).backgroundColor].every(c => (rgb(c)[3] ?? 1) === 1)
            if (!solid || (a + .05) / (b + .05) < 4.5) poor.push(`${name} ${look} ${color} on ${backgroundColor}`)
        }
        select.remove(); readextra.look(style, appearance ?? 'system')
        return poor
    })
    assert.deepEqual(poor, [])
})
await check('the globe changes the language from the library', async () => {
    await page.click('.nav-foot [aria-label=語言]'); await page.click('.sheet >> text=Français'); await wait(100)
    assert.match(await page.locator('.nav-scroll').innerText(), /Favoris/)
    await page.click('.nav-foot [aria-label=Langue]'); await page.click('.sheet >> text=繁體中文'); await wait(100)
    assert.match(await page.locator('.nav-scroll').innerText(), /最愛/)
})
await check('a renamed book keeps its progress', async () => {
    await open('霧港舊事')
    await page.keyboard.press('ArrowRight'); await wait(500)
    const { at } = await where()
    await page.evaluate(() => readextra.reader.close())
    renameSync(path.join(root, '舊檔/《霧港舊事》作者：陳默.txt'), path.join(root, '小說/《霧港舊事》作者：陳默（完）.txt'))
    await until(() => readextra.store.books.some(b => b.p.includes('（完）')))
    assert.equal(await page.evaluate(() => { const b = readextra.store.books.find(b => b.p.includes('（完）')); return readextra.store.state(b.id).at }), at)
})
await check('an unplugged disk hides the books but keeps the progress', async () => {
    const before = await page.evaluate(() => Object.keys(readextra.store.states).length)
    renameSync(root, root + '-gone')
    await page.evaluate(() => readextra.library.refresh(true))
    assert.equal((await titles()).length, 0)
    assert.equal(await page.locator('.notice').count(), 1)
    renameSync(root + '-gone', root)
    await page.evaluate(() => readextra.library.refresh(true))
    assert.ok((await titles()).length >= 14)
    assert.equal(await page.evaluate(() => Object.keys(readextra.store.states).length), before)
})
await check('search: a few letters, Traditional finds Simplified and back', async () => {
    const search = async q => { await page.fill('.search input', q); await wait(80); return page.locator('.book strong').allInnerTexts() }
    assert.deepEqual(await search('雲海'), ['云海漫游手册'])
    assert.deepEqual(await search('漫遊'), ['云海漫游手册'])
    assert.deepEqual(await search('張遠'), ['云海漫游手册'])
    assert.deepEqual(await search('龍與'), ['龙与少年'])
    assert.deepEqual(await search('三体'), ['三體問題之外'])
    assert.deepEqual(await search('书店'), ['雨夜書店'])
    await page.fill('.search input', '')
})
await check('a file that vanished while the app looked away leaves quietly', async () => {
    await page.evaluate(() => rxDesktop.watch([]))
    cpSync(path.join(root, '小說/深海來信.epub'), path.join(root, '暫時.epub'))
    await page.keyboard.press('F5')
    await until(() => readextra.store.books.some(b => b.p.includes('暫時')))
    rmSync(path.join(root, '暫時.epub'))
    await page.evaluate(() => readextra.library.openBook(readextra.store.books.find(b => b.p.includes('暫時'))))
    await until(() => !readextra.reader.isOpen && !readextra.store.books.some(b => b.p.includes('暫時')))
    assert.equal(await page.locator('.scrim').count(), 0)
    await page.evaluate(() => rxDesktop.watch(readextra.store.folders))
})
await check('shelves: create, add several books, rename, delete, undo', async () => {
    await page.click('text=新增書庫'); await page.fill('.sheet input', '科幻'); await page.keyboard.press('Enter'); await wait(100)
    // the new shelf is empty and shows how to fill it
    assert.equal(await page.locator('.title-row h1').innerText(), '科幻'); assert.equal(await page.locator('.empty .btn.primary').innerText(), '挑選書籍')
    await page.click('.side >> text=全部書籍')
    await page.click('.book >> nth=0', { modifiers: ['Control'] }); await page.click('.book >> nth=1'); await page.click('.book >> nth=2')
    await page.click('.bar >> text=加入書庫'); await page.click('.sheet .menu-item >> text=科幻'); await page.click('.sheet footer button')
    await page.click('.side >> text=科幻'); await wait(100)
    assert.equal(await page.locator('.book').count(), 3)
    await page.evaluate(() => { const [s] = readextra.store.shelves; readextra.store.renameShelf(s.id, '太空') })
    assert.equal(await page.locator('.title-row h1').innerText(), '太空')
    await page.click('.title-row .icon-btn'); await page.click('.menu >> text=刪除書庫'); await wait(100)
    assert.equal(await page.evaluate(() => readextra.store.shelves.length), 0)
    assert.ok((await titles()).length >= 14)
    await page.click('.toast button'); await wait(100)
    assert.equal(await page.evaluate(() => readextra.store.books.filter(b => b.sh?.length).length), 3)
})
await check('favourites', async () => {
    await page.click('.side >> text=全部書籍')
    await page.click('.book .more >> nth=0'); await page.click('.menu >> text=加入最愛')
    await page.click('.side >> text=最愛'); await wait(100)
    assert.equal(await page.locator('.book').count(), 1)
    await page.click('.side >> text=全部書籍')
})
await check('one page upright, two sideways, and the place is kept', async () => {
    await open('深海來信')
    await page.keyboard.press('ArrowRight'); await wait(500)
    const { fraction } = await where()
    const resize = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.setMinimumSize(200, 200); win.setContentSize(w, h) }, [w, h])
    assert.equal(await page.evaluate(() => readextra.reader.viewer.isDouble), true)
    await resize(800, 1000); await wait(700)
    assert.equal(await page.evaluate(() => readextra.reader.viewer.isDouble), false)
    assert.ok(Math.abs((await where()).fraction - fraction) < 0.02, 'moved')
    await resize(1280, 840); await wait(700)
    assert.equal(await page.evaluate(() => readextra.reader.viewer.isDouble), true)
    assert.ok(Math.abs((await where()).fraction - fraction) < 0.02, 'moved back')
    await open('城市交通與閱讀習慣研究')
    await page.keyboard.press('ArrowRight'); await wait(300)
    assert.equal(await page.locator('.pdf-page').count(), 2)
    await resize(800, 1000); await wait(500)
    assert.equal(await page.locator('.pdf-page').count(), 1)
    await resize(1280, 840); await wait(500)
})
await check('every page of a book can be reached by turning pages', async () => {
    await open('深海來信')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(300)
    let last = -1, steps = 0
    for (; steps < 120; steps++) {
        const { fraction } = await where()
        assert.ok(fraction >= last - 1e-6, `went back from ${last} to ${fraction}`)
        if (fraction > 0.985) break
        last = fraction
        await page.evaluate(() => readextra.reader.viewer.next()); await wait(170)
    }
    assert.ok(last > 0.9, 'reached ' + last)
    await page.evaluate(() => readextra.reader.viewer.prev()); await wait(200)
    assert.ok((await where()).fraction <= last)
})
await check('bookmarks and highlights', async () => {
    await open('深海來信')
    await page.click('.reader-top >> text=書籤')
    assert.equal(await page.locator('.reader-top [aria-pressed=true]').count(), 1)
    const frame = page.frames().find(f => f.url().startsWith('blob:'))
    await frame.evaluate(() => {
        const p = document.querySelectorAll('p')[1], range = document.createRange()
        range.setStart(p.firstChild, 2); range.setEnd(p.firstChild, 9)
        getSelection().removeAllRanges(); getSelection().addRange(range)
        document.dispatchEvent(new PointerEvent('pointerup'))
    })
    await page.click('.popup >> text=畫線'); await wait(300)
    const mark = await page.evaluate(() => readextra.store.state(readextra.reader.book.id).marks[0])
    assert.equal([...mark.text].length, 7)
    await open('深海來信')
    await page.click('.reader-top >> text=目錄'); await page.click('.tabs >> text=畫線')
    assert.match(await page.locator('.note span').first().innerText(), new RegExp(mark.text))
    await page.click('.tabs >> text=書籤')
    assert.equal(await page.locator('.note').count(), 1)
    await page.keyboard.press('Escape')
})
await check('search inside a book ignores the script and offers the way back', async () => {
    await open('云海漫游手册')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(300)
    const { at } = await where()
    await page.keyboard.press('Control+f'); await page.fill('.panel input', '燈塔'); await page.keyboard.press('Enter')
    await until(() => /^找到 \d+ 處$/.test(document.querySelector('.panel .hint').textContent))
    assert.ok(await page.locator('.found-list button').count() > 20)
    await page.locator('.found-list button').nth(30).click(); await wait(600)
    assert.notEqual((await where()).at, at)
    await page.keyboard.press('Escape')
    // a chapter chosen by mistake can be undone
    await page.click('.reader-top >> text=目錄'); await wait(500); const here = (await where()).at
    await page.locator('.toc-list button').nth(20).click(); await wait(700)
    await page.click('.toast button'); await wait(600)
    assert.equal((await where()).at, here)
    await page.keyboard.press('Escape')
})
await check('converting between scripts keeps the place', async () => {
    await open('云海漫游手册')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0.4)); await wait(500)
    const before = await where()
    await page.click('.reader-top >> text=版面'); await page.click('.panel >> text=繁體'); await wait(1200)
    const text = await page.frames().find(f => f.url().startsWith('blob:')).evaluate(() => document.body.innerText)
    assert.match(text, /燈塔|車票|書|風/)
    assert.doesNotMatch(text, /灯塔|车票/)
    assert.ok(Math.abs((await where()).fraction - before.fraction) < 0.01)
    await page.click('.panel >> text=原文'); await wait(900); await page.keyboard.press('Escape')
})
await check('reading aloud follows the text and turns pages (plugin voice)', async () => {
    await page.evaluate(async () => {
        const wav = `(() => { const n = 400, b = new DataView(new ArrayBuffer(44 + n * 2)); const w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 16000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true); return new Uint8Array(b.buffer) })()`
        await readextra.plugins.install({ manifest: { id: 'test-voice', name: 'test', main: 'm.js' }, files: { 'm.js': `readextra.voices.register({ id: 'v', name: 'v', lang: 'zh', speak: () => ({ data: ${wav}, type: 'audio/wav' }) })` } })
        await new Promise(r => setTimeout(r, 300))
        readextra.store.set({ speech: { rate: 3, voice: 'test-voice/v' } })
    })
    await open('深海來信')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(400)
    const start = await where()
    await page.click('.reader-top >> text=朗讀')
    // how soon the page turns depends on its size, which differs between the styles
    await page.waitForFunction(f => readextra.reader.viewer.location.fraction > f + 0.05, start.fraction, { timeout: 25000 })
    const { s, i } = await page.evaluate(() => readextra.reader.speech.position)
    assert.ok(s * 1000 + i > 20)
    await page.click('.speech-bar >> text=結束')
    await open('掃描文件'); await page.click('.reader-top >> text=朗讀'); await wait(500)
    assert.match(await page.locator('.toast').innerText(), /掃描/)
    await page.evaluate(() => readextra.plugins.remove('test-voice'))
})
await check('books that cannot be opened say why', async () => {
    await page.evaluate(() => { readextra.reader.close(); readextra.library.openBook(readextra.store.books.find(b => b.t === '壞掉的書')) }); await wait(600)
    assert.match(await page.locator('.message').innerText(), /損壞/)
    await page.click('.message .btn')
})
await check('the place survives closing the program', async () => {
    await open('三體問題之外')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0.31)); await wait(500)
    const { at } = await where()
    await app.close();
    ({ app, page, log } = await launch({ data }))
    await wait(1200)
    assert.equal(await page.evaluate(() => { const b = readextra.store.books.find(b => b.t === '三體問題之外'); return readextra.store.state(b.id).at }), at)
    assert.match(await page.locator('.resume').innerText(), /三體問題之外/)
    await page.click('.resume')
    await until(() => readextra.reader.viewer?.location)
    await wait(300)
    assert.equal((await where()).at, at)
})
await check('scripts inside books never run', async () => {
    assert.equal(await page.evaluate(() => globalThis.hacked), undefined)
})
await check('no unexpected errors', async () => {
    assert.deepEqual(log.filter(l => /PAGEERROR/.test(l)), [])
})
await app.close()
rmSync(path.dirname(root), { recursive: true, force: true })
console.log(`${passed} passed`)
