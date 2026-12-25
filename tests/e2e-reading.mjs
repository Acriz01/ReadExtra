// Checks for turning, scrolling, comics, colours and choosing several books.
// Usage: ELECTRON=/path/to/electron BOOKS=/folder/with/test/books node tests/e2e-reading.mjs [part of a name]
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { launch } from './run.mjs'
import { makeEpub } from './make-epub.mjs'

const root = path.join(mkdtempSync(path.join(tmpdir(), 'rx-read-')), '書庫')
cpSync(process.env.BOOKS, root, { recursive: true })
// a comic that does not say that it is one: every chapter is a picture
const drawing = i => [`p${i}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1140" viewBox="0 0 800 1140"><rect width="800" height="1140" fill="#fff"/><rect x="40" y="40" width="720" height="1060" fill="hsl(${i * 23} 50% 60%)"/></svg>`]
const comic = name => makeEpub(path.join(root, '漫畫', `${name}.epub`), {
    title: name, files: Array.from({ length: 16 }, (_, i) => drawing(i)),
    pages: Array.from({ length: 16 }, (_, i) => i === 9 ? '<h1>作者的話</h1><p>謝謝大家看到這裡。</p>' : `<div style="padding: 20px"><img src="p${i}.svg" style="width: 100%"/></div>`),
})
comic('貓偵探 1'); comic('貓偵探 2')
// comics put their picture in the middle in several ways, and some only fit the screen they were made for
const placed = (name, style, fixed) => makeEpub(path.join(root, '漫畫', `${name}.epub`), { title: name, fixed, files: Array.from({ length: 8 }, (_, i) => drawing(i)), pages: Array.from({ length: 8 }, (_, i) => `<div style="position: relative; width: 100%; height: 100%"><div><img src="p${i}.svg" style="${style}"/></div></div>`) })
const PLACED = { '置中 1': ['position: absolute; left: 50%; margin-left: -400px'], '置中 2': ['position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)'], '置中 3': ['position: relative; left: 50%; float: right'], '置中 4': ['position: absolute; left: 50%; height: 100%', 'width=800, height=1140'], '置中 5': ['position: absolute; left: 50%; height: 100%', 'width=1072, height=1140'], '跨頁': ['position: absolute; left: 50%; width: 100%', 'width=400, height=1140'] }
for (const [name, args] of Object.entries(PLACED)) placed(name, ...args)

let passed = 0
const only = process.argv[2]
const { app, page, log } = await launch({ folders: [root], settings: { language: 'zh-Hant', seenHint: true } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const wait = ms => page.waitForTimeout(ms)
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 })
const check = async (name, run) => {
    if (only && !only.split('|').some(part => name.includes(part))) return
    try { await run(); passed++; console.log('✓', name) }
    catch (error) { process.exitCode = 1; console.log('✗', name, '\n   ', String(error.stack ?? error).split('\n').slice(0, 6).join('\n    ')) }
    // every check starts with the settings that people start with
    await page.evaluate(() => { readextra.reader.close(); readextra.store.setReader({ flow: 'turn', pdfFlow: 'turn', pages: 'auto', pdfPages: 'auto', theme: 'white', ink: 'auto', turnEffect: false, pdfColours: 'auto' }); readextra.store.set({ turnKeys: { prev: '', next: '' } }) })
}
const open = async title => {
    await page.evaluate(t => { readextra.reader.close(); readextra.library.openBook(readextra.store.books.find(b => b.t === t)) }, title)
    await until(() => readextra.reader.viewer?.location && !readextra.reader.el.matches('.loading, .arriving'))
    await wait(400)
}
const set = async patch => { await page.evaluate(p => { readextra.store.setReader(p); readextra.reader.viewer.apply(readextra.reader.settings) }, patch); await wait(700) }
const look = () => page.evaluate(() => { const v = readextra.reader.viewer; return { ...v.location, start: v.atStart, end: v.atEnd, comic: v.isComic, rtl: v.rtl } })
const go = async fraction => { await page.evaluate(f => readextra.reader.viewer.goToFraction(f), fraction); await wait(500) }
const wheel = async (times, dy = 120, dx = 0) => { await page.mouse.move(640, 430); for (let i = 0; i < times; i++) { await page.mouse.wheel(dx, dy); await wait(30) } await wait(500) }
const pull = async (from, to) => {
    await page.mouse.move(...from); await page.mouse.down()
    for (let i = 1; i <= 8; i++) { await page.mouse.move(from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8); await wait(14) }
    await page.mouse.up(); await wait(800)
}
const place = () => page.evaluate(() => { const { renderer } = document.querySelector('foliate-view'); return Math.round(renderer.start ?? (renderer.sideways ? Math.abs(renderer.scrollLeft) : renderer.scrollTop)) })
const press = async (key, ms = 500) => { await page.keyboard.press(key); await wait(ms) }
await until(() => readextra.store.books.length >= 16 && readextra.store.books.every(b => b.iv))

await check('a cover offers one arrow, and pressing on the cover goes on', async () => {
    await open('深海來信'); await go(0)
    assert.deepEqual(await page.locator('.turn-arrow').evaluateAll(list => list.map(el => el.hidden)), [true, false])
    const { fraction } = await look()
    await page.locator('.turn-arrow.right').click(); await wait(500)
    assert.ok((await look()).fraction > fraction); assert.equal(await page.locator('.turn-arrow.left').isVisible(), true)
    await page.locator('.turn-arrow.left').click(); await wait(500); assert.equal((await look()).fraction, fraction)
    await open('貓偵探 1'); await page.mouse.click(640, 430); await wait(500)
    assert.equal((await look()).pageLabel, '2–3'); assert.equal(await page.locator('.image-tools').count(), 0)
})
await check('arrow keys turn pages, and so does a key of one’s own', async () => {
    await open('深海來信'); await go(.3); const a = (await look()).fraction
    await press('ArrowRight'); const b = (await look()).fraction; assert.ok(b > a); await press('ArrowLeft'); assert.equal((await look()).fraction, a)
    await press('ArrowDown'); assert.equal((await look()).fraction, b); await press('ArrowUp')
    await page.evaluate(() => readextra.reader.openPanel('layout')); await wait(200)
    await page.locator('.keys .choice').nth(1).click(); await press('KeyJ', 100); assert.equal(await page.locator('.keys .choice').nth(1).innerText(), 'J')
    await page.keyboard.press('Escape'); await wait(200)
    await press('KeyJ'); assert.equal((await look()).fraction, b)
})
await check('the mouse pulls pages, and still selects text', async () => {
    await open('深海來信'); await go(.3); const a = (await look()).fraction
    await pull([1240, 200], [900, 205]); const b = (await look()).fraction; assert.ok(b > a, 'pulled to the left goes on')
    await pull([40, 200], [380, 205]); assert.equal((await look()).fraction, a)
    const frame = page.frames().find(f => f.url().startsWith('blob:'))
    // slowly over the letters: that is selecting
    const at = await frame.evaluate(() => { const node = [...document.querySelectorAll('p')].at(0).firstChild, range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 12); const r = range.getClientRects()[0], f = frameElement.getBoundingClientRect(); return { x: f.left + r.left + 3, y: f.top + r.top + r.height / 2, on: f.left + r.left > 0 && f.left + r.left < 1200 } })
    if (at.on) {
        await page.mouse.move(at.x, at.y); await page.mouse.down(); await wait(400)
        for (let i = 1; i <= 8; i++) { await page.mouse.move(at.x + i * 18, at.y); await wait(30) }
        await page.mouse.up(); await wait(300)
        assert.ok((await frame.evaluate(() => getSelection().toString())).length >= 4, 'selected'); assert.equal((await look()).fraction, a)
    }
})
await check('text scrolls up and down or sideways, through all chapters', async () => {
    for (const book of ['深海來信', '雨夜書店']) for (const flow of ['vertical', 'horizontal']) {
        await open(book); await set({ flow }); await go(.25)
        const from = await place(), a = (await look()).fraction
        await wheel(2); assert.notEqual(await place(), from, `${book} ${flow}`)
        await wheel(45); assert.ok((await look()).fraction > a + .1, `${book} ${flow} went on`)
        await wheel(70, -120); assert.ok((await look()).fraction < a, `${book} ${flow} went back`)
        await set({ flow: 'turn' })
    }
})
await check('the turning effect turns to the same page as without it', async () => {
    await open('深海來信'); await go(.3); const steps = async () => { const list = []; for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) { await press(key, 900); list.push((await look()).fraction) } return list }
    const plain = await steps(); await press('ArrowLeft'); await set({ turnEffect: true })
    assert.deepEqual(await steps(), plain); assert.equal(await page.locator('.leaf').count(), 0)
    // a tap while the paper is still moving must not break anything
    for (let i = 0; i < 4; i++) await press('ArrowRight', 90); await wait(1200); assert.ok((await look()).fraction > plain[2])
})
await check('comics scroll as one strip with the wheel, also when the file does not say that it is one', async () => {
    await open('貓偵探 1'); await go(0); const first = await look(); assert.deepEqual([first.comic, first.pages, first.pageLabel], [true, 16, '1'])
    await set({ flow: 'vertical' }); await wheel(3); assert.ok(await place() > 200, 'moved')
    await wheel(20); const later = await look(); assert.ok(later.page >= 2, String(later.page))
    // the place within a page is kept
    await go(.4); await wheel(3); const { at } = await look(); assert.match(at, /@0:/); const top = await place()
    await open('貓偵探 1'); assert.equal((await look()).at, at); assert.ok(Math.abs(await place() - top) < 4)
    await press('End', 700); await wheel(12); const last = await look(); assert.deepEqual([last.end, last.fraction, last.page], [true, 1, 16])
    // only what is near is in memory
    assert.ok(await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents().length) < 14)
    await set({ flow: 'horizontal' }); await press('Home', 700); await wheel(6); assert.ok((await look()).page >= 2)
    await pull([640, 400], [240, 400]); assert.ok(await place() > 700)
})
await check('the picture of a comic fills its page, however the file places it', async () => {
    for (const name of Object.keys(PLACED)) for (const flow of ['turn', 'vertical', 'horizontal']) {
        await open(name); await set({ flow }); await go(.5)
        const boxes = await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents().map(({ doc }) => { const { x, y, width, height } = doc.querySelector('img').getBoundingClientRect(), { innerWidth, innerHeight } = doc.defaultView; return [x, y, width - innerWidth, height - innerHeight].map(Math.round) }))
        assert.ok(boxes.length); for (const box of boxes) assert.deepEqual(box, [0, 0, 0, 0], `${name} ${flow}`)
    }
})
await check('a comic can be read from right to left, and the next volume follows it', async () => {
    await open('貓偵探 1'); await go(0); await page.evaluate(() => readextra.reader.openPanel('layout')); await wait(200)
    await page.click('.panel >> text=由右往左'); await wait(500); await page.keyboard.press('Escape')
    await press('ArrowLeft'); assert.equal((await look()).pageLabel, '2–3')
    const [second, third] = await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents().map(({ doc }) => [doc.defaultView.frameElement.getBoundingClientRect().left, doc.querySelector('img').getBoundingClientRect().width]).sort((a, b) => b[0] - a[0]))
    assert.ok(second[0] > third[0] && second[1] === 800)
    await open('貓偵探 2'); assert.equal((await look()).rtl, true); await set({ flow: 'horizontal' }); await go(0); await wheel(8)
    assert.ok((await look()).page >= 2); assert.ok(await page.evaluate(() => document.querySelector('foliate-view').renderer.scrollLeft) < 0)
    await open('深海來信'); assert.equal((await look()).rtl, false)
})
await check('a PDF: words follow the background, pictures and comics keep their colours', async () => {
    const filter = () => page.locator('.pdf-page.ready canvas').first().evaluate(el => [getComputedStyle(el).filter, getComputedStyle(el).mixBlendMode])
    await page.evaluate(() => readextra.store.setReader({ theme: 'dark' }))
    await open('城市交通與閱讀習慣研究'); await until(() => document.querySelector('.pdf-page.ready')); assert.match((await filter())[0], /invert/)
    await open('掃描文件'); await until(() => document.querySelector('.pdf-page.ready')); assert.deepEqual(await filter(), ['none', 'normal'])
    await set({ pdfColours: 'all' }); assert.match((await filter())[0], /invert/)
    await set({ theme: 'paper', pdfColours: 'auto' }); assert.deepEqual(await filter(), ['none', 'normal'])
    await open('城市交通與閱讀習慣研究'); await until(() => document.querySelector('.pdf-page.ready')); assert.equal((await filter())[1], 'multiply')
    await set({ pdfColours: 'keep' }); assert.deepEqual(await filter(), ['none', 'normal'])
})
await check('a PDF scrolls both ways and turns with keys, wheel and mouse', async () => {
    await open('城市交通與閱讀習慣研究'); await go(0); await press('ArrowRight'); assert.equal((await look()).pageLabel, '2–3')
    await wheel(1); assert.equal((await look()).pageLabel, '4–5'); await pull([1240, 200], [900, 205]); assert.equal((await look()).pageLabel, '6–7')
    await set({ pdfFlow: 'vertical' }); let { page: n } = await look(); await wheel(16); assert.ok((await look()).page > n)
    await set({ pdfFlow: 'horizontal' }); ({ page: n } = await look()); await wheel(12); assert.ok((await look()).page > n); await pull([640, 400], [900, 400])
})
await check('colours of the page and of the letters can be chosen freely', async () => {
    await open('深海來信'); await page.click('.reader-top >> text=版面'); await wait(200)
    const colours = () => page.frames().find(f => f.url().startsWith('blob:')).evaluate(() => { const { color, backgroundColor } = getComputedStyle(document.body); return [color, backgroundColor] })
    await page.click('.panel >> text=棕'); await wait(200); assert.equal((await colours())[0], 'rgb(90, 53, 23)')
    await page.locator('.panel .choice.own').nth(1).click(); await wait(200); await page.locator('.panel .colour-code').last().fill('#203040'); await wait(300)
    assert.equal((await colours())[1], 'rgb(32, 48, 64)'); assert.equal(await page.locator('.panel .warning').isVisible(), true)
    await page.locator('.panel .choice', { hasText: '自動' }).first().click(); await wait(200); assert.equal(await page.locator('.panel .warning').isVisible(), false)
})
await check('several books at once: a button, Shift, and choosing for a shelf', async () => {
    await page.evaluate(() => { readextra.store.addShelf('偵探', '#d64545'); readextra.library.go({ view: 'all' }) }); await wait(200)
    const shelf = () => page.evaluate(() => readextra.store.books.filter(b => b.sh?.includes(readextra.store.shelves.at(-1).id)).map(b => b.t).sort())
    await page.click('.bar >> text=多選'); await page.locator('.book').nth(0).click(); await page.locator('.book').nth(3).click({ modifiers: ['Shift'] })
    assert.equal(await page.locator('.bar .chosen').innerText(), '已選 4 本')
    await page.click('.bar >> text=全選'); assert.equal(await page.evaluate(() => readextra.library.selected.size), await page.evaluate(() => readextra.store.visible.length))
    await page.click('.bar >> text=全不選'); assert.equal(await page.evaluate(() => readextra.library.selected.size), 0); await page.keyboard.press('Escape')
    // searching goes on while choosing, and what was chosen before stays
    await page.click('.side >> text=偵探'); await page.click('.empty >> text=挑選書籍'); await wait(200)
    await page.fill('.bar .search input', '貓偵探'); await wait(200); for (const book of await page.locator('.book').all()) await book.click()
    await page.fill('.bar .search input', '雨夜'); await wait(200); await page.locator('.book').first().click()
    await page.click('.bar >> text=完成'); await wait(300); assert.deepEqual(await shelf(), ['貓偵探 1', '貓偵探 2', '雨夜書店'].sort())
    assert.equal(await page.locator('.title-row h1').innerText(), '偵探')
    // taking some out again, and changing one's mind
    await page.click('.bar >> text=多選'); await page.locator('.book').first().click(); await page.click('.bar >> text=移出書庫'); await wait(200); assert.equal((await shelf()).length, 2)
    await page.click('.toast button'); await wait(200); assert.equal((await shelf()).length, 3)
    await page.click('.title-row >> text=挑選書籍'); await wait(200); await page.locator('.book').first().click(); await page.keyboard.press('Escape'); await wait(200); assert.equal((await shelf()).length, 3)
})
await check('shelves have colours, in the list and on the books', async () => {
    await page.evaluate(() => { if (!readextra.store.shelves.length) readextra.store.setShelf([readextra.store.books[0].id], readextra.store.addShelf('偵探', '#d64545').id, true); readextra.library.go({ view: 'all' }) }); await wait(200)
    assert.equal(await page.locator('.nav-item.labelled').first().evaluate(el => el.style.getPropertyValue('--label')), '#d64545'); assert.ok(await page.locator('.book .labels i').count() > 0)
    await page.locator('.nav-item.labelled').first().click({ button: 'right' }); await page.click('.menu >> text=顏色'); await page.locator('.label-colour').nth(6).click(); await page.keyboard.press('Escape')
    const { c } = await page.evaluate(() => readextra.store.shelves.at(-1)); assert.match(c, /^#[0-9a-f]{6}$/); assert.notEqual(c, '#d64545')
})
await check('a second folder is there at once, and its books follow', async () => {
    const second = path.join(root, '..', '第二個資料夾'); cpSync(path.join(root, '小說/深海來信.epub'), path.join(second, '新的.epub'), { recursive: true }); appendFileSync(path.join(second, '新的.epub'), ' ')
    // reading takes long, as on a memory card
    await page.evaluate(() => { const real = globalThis.fetch; globalThis.slow = true; globalThis.fetch = async (url, ...rest) => { if (globalThis.slow && String(url).startsWith('/~scan')) await new Promise(r => setTimeout(r, 1500)); return real(url, ...rest) } })
    // even while another round is running
    await page.evaluate(p => { readextra.library.go({ view: 'folders' }); readextra.store.refresh(); readextra.store.addFolders([p]) }, second); await wait(150)
    assert.equal(await page.locator('.rows .row').count(), 2); assert.match(await page.locator('.rows .row').nth(1).innerText(), /第二個資料夾[\s\S]*讀取中/)
    await until(() => readextra.store.books.some(b => b.p.includes('第二個資料夾'))); await page.evaluate(() => { globalThis.slow = false }); await until(() => !readextra.store.scanning)
    assert.match(await page.locator('.rows .row').nth(1).innerText(), /1$/); assert.equal(await page.locator('.rows .busy').count(), 0)
    assert.deepEqual(await page.locator('.nav-group', { hasText: '瀏覽' }).locator('.nav-item').allInnerTexts(), ['按作者', '按資料夾', '按格式', '介面風格'])
    assert.equal(await page.locator('.nav-with', { hasText: '按資料夾' }).locator('[aria-label=新增資料夾]').count(), 1)
    assert.equal(await page.locator('.title-row .btn', { hasText: '新增資料夾' }).count(), 1)
})
await check('a folder that is switched off is seen nowhere, and comes back with its progress', async () => {
    const all = await page.evaluate(() => { const { store, library } = readextra, book = store.books.find(b => b.p.includes('第二個資料夾')); store.setState(book.id, { at: 'x', f: .5, last: Date.now() + 9e6 }); store.setFavourite([book.id], true); library.go({ view: 'folder', path: store.folders[1] }); return store.visible.length })
    await page.click('.nav-foot >> text=設定'); assert.equal(await page.locator('.folder-row .switch').count(), 2)
    await page.locator('.folder-row .switch').nth(1).click(); assert.equal(await page.locator('.folder-row.off').count(), 1); await page.keyboard.press('Escape')
    // the folder that was open closes by itself
    assert.equal(await page.locator('.rows .row').count(), 1); assert.ok(!(await page.locator('.library').innerText()).includes('第二個資料夾'))
    for (const view of ['all', 'reading', 'favourites']) { await page.evaluate(view => readextra.library.go({ view }), view); assert.equal(await page.evaluate(() => [...document.querySelectorAll('.library [data-id]')].filter(el => readextra.store.get(el.dataset.id).p.includes('第二個資料夾')).length), 0, view) }
    assert.deepEqual(await page.evaluate(() => [readextra.store.visible.length, readextra.store.present.length]), [all - 1, all])
    await page.evaluate(() => readextra.store.refresh()); assert.equal(await page.evaluate(() => readextra.store.visible.length), all - 1)
    await page.evaluate(() => readextra.store.hideFolder(readextra.store.folders[0], true)); assert.match(await page.locator('.empty').innerText(), /資料夾都關閉了/)
    await page.evaluate(() => { for (const f of readextra.store.folders) readextra.store.hideFolder(f, false) })
    assert.equal(await page.evaluate(() => { const { store } = readextra; return store.state(store.visible.find(b => b.p.includes('第二個資料夾')).id).f }), .5)
    await page.evaluate(() => readextra.library.go({ view: 'all' }))
})
await check('the problem log tells what happened', async () => {
    await page.evaluate(() => console.warn('something odd', new Error('test'))); await page.click('.nav-foot >> text=設定'); await page.click('.sheet >> text=進階'); await page.click('.sheet >> text=問題紀錄')
    const text = await page.locator('pre.log').innerText(); assert.match(text, /--- ReadExtra \d/); assert.match(text, /folder .+: \d+ books, [\d.]+ s/); assert.match(text, /something odd/)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape')
})
assert.deepEqual(errors, [])
void log
console.log(`${passed} passed`)
await app.close()
