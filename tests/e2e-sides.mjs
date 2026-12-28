// Books whose lines run downwards: every page, also a picture, is turned to the
// same side, and the page moves sideways as paper does.
// Usage: ELECTRON=/path/to/electron node tests/e2e-sides.mjs
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { launch } from './run.mjs'
import { makeEpub } from './make-epub.mjs'

const root = mkdtempSync(path.join(tmpdir(), 'rx-sides-'))
const picture = '<div><img src="a.svg" alt="" style="height:100%"/></div>'
const files = [['a.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 80" width="600" height="800"><rect width="60" height="80" fill="#fff"/><text x="9" y="40" font-size="9">圖一</text></svg>']]
const text = (n, mark) => Array.from({ length: n }, (_, i) => `<p id="p${i}">${mark}${i}。直排的文字從上往下寫，一行寫滿了就換到左邊的下一行，整頁讀完再翻到左邊的下一頁。</p>`).join('')
const down = '<style>html{writing-mode:vertical-rl}</style>'
const pages = [picture, `${down}<h1>第一章</h1>${text(46, '甲')}`, `<h1>附錄</h1>${text(60, '乙')}`, picture, `${down}<h1>第二章</h1>${text(30, '丙')}`]
makeEpub(path.join(root, '直排.epub'), { title: '直排', pages, files, dir: 'rtl' })
makeEpub(path.join(root, '沒說方向.epub'), { title: '沒說方向', pages, files })
makeEpub(path.join(root, '橫排.epub'), { title: '橫排', pages: [picture, `<h1>第一章</h1>${text(60, '丁')}`, picture, text(40, '戊')], files })

const { app, page, log } = await launch({ folders: [root], settings: { language: 'zh-Hant', style: 'plain', view: 'list', seenHint: true }, size: [800, 1100], android: true })
await page.waitForFunction(() => readextra.store.books.length === 3 && readextra.store.books.every(b => b.iv), null, { timeout: 20000 })
const cdp = await page.context().newCDPSession(page)
const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]).then(() => page.waitForTimeout(400))
await size(800, 1100)
await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
const wait = ms => page.waitForTimeout(ms)
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
const drag = async (from, to, y = 500) => {
    await touch('touchStart', from, y)
    for (let i = 1; i <= 6; i++) { await touch('touchMove', from + (to - from) * i / 6, y + i); await wait(14) }
}
const swipe = async (from, to) => { await drag(from, to); await touch('touchEnd'); await wait(750) }
const open = async title => {
    await page.evaluate(title => { readextra.reader.close(); const { store, library } = readextra; const book = store.books.find(b => b.t === title); store.setState(book.id, { at: undefined, f: 0 }); library.openBook(book) }, title)
    await page.waitForFunction(() => readextra.reader.viewer?.location && !readextra.reader.el.classList.contains('loading') && !document.querySelector('.opening'), null, { timeout: 9000 }); await wait(400)
}
const place = () => page.evaluate(() => readextra.reader.viewer.location.fraction ?? 0)
const set = layout => page.evaluate(layout => { const { reader, store } = readextra; store.set({ reader: { ...store.settings.reader, ...layout } }); return reader.viewer.apply(reader.settings) }, layout).then(() => wait(500))
/** Where a paragraph stands on the screen, or null. */
const seen = () => page.evaluate(() => {
    const frame = document.querySelector('foliate-view').renderer.getContents()[0].doc.defaultView.frameElement
    const { left, top } = frame.getBoundingClientRect(), doc = frame.contentDocument, out = {}
    for (const p of doc.querySelectorAll('p')) for (const r of p.getClientRects()) {
        const x = r.left + left, y = r.top + top
        if (x + r.width > 1 && x < innerWidth - 1 && y + r.height > 1 && y < innerHeight - 1) out[p.id] ??= [Math.round(x), Math.round(y)]
    }
    return out
})
let passed = 0
const check = async (name, run) => {
    try { await run(); passed++; console.log('✓', name) }
    catch (error) { process.exitCode = 1; console.log('✗', name, '\n   ', String(error.stack ?? error).split('\n').slice(0, 12).join('\n    ')) }
}
/** Goes through the whole book with one movement, and back with the other. */
const through = async (on, back) => {
    const places = [await place()], met = new Map()
    // no paragraph may get lost
    const look = async () => {
        const index = await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents()[0].index)
        for (const id of Object.keys(await seen())) met.set(index, (met.get(index) ?? new Set()).add(id))
    }
    await look()
    for (let i = 0; i < 80 && !await page.evaluate(() => readextra.reader.viewer.atEnd); i++) {
        await swipe(...on); places.push(await place()); await look()
        assert.ok(places.at(-1) > places.at(-2), `page ${i + 2} comes after ${places.at(-2)}, not ${places.at(-1)}`)
    }
    assert.ok(places.length > 8, `${places.length} pages`)
    for (const [index, ids] of met) {
        const all = await page.evaluate(async index => (await readextra.reader.viewer.book.sections[index].createDocument()).querySelectorAll('p').length, index)
        assert.equal(ids.size, all, `chapter ${index} is shown whole`)
    }
    for (const at of places.slice(0, -1).reverse()) { await swipe(...back); assert.ok(Math.abs(await place() - at) < 1e-6, `back to ${at}, not ${await place()}`) }
}
const toRight = [150, 650], toLeft = [650, 150]
await check('read from the right: the same swipe goes on through text, pictures and an appendix', async () => { await open('直排'); await through(toRight, toLeft) })
await check('the same when the book does not say its side, and it is remembered', async () => {
    await open('沒說方向'); await swipe(...toLeft); assert.equal(await page.evaluate(() => readextra.reader.viewer.rtl), true)
    await open('沒說方向'); assert.equal(await page.evaluate(() => readextra.reader.viewer.rtl), true); await through(toRight, toLeft)
})
await check('read from the left: nothing changed', async () => { await open('橫排'); await through(toLeft, toRight) })
await check('the page follows the finger sideways and does not move up or down', async () => {
    await open('直排'); await swipe(...toRight); await swipe(...toRight)
    const before = await seen(), id = Object.keys(before)[4]
    await drag(300, 500); const during = await seen()
    assert.equal(during[id][1], before[id][1], 'height'); assert.ok(Math.abs(during[id][0] - before[id][0] - 200) < 12, `moved by ${during[id][0] - before[id][0]}`)
    // the next page is already coming in from the left
    assert.ok(Object.keys(during).some(other => !(other in before)), 'the next page'); await touch('touchEnd'); await wait(600)
})
await check('no line is cut, in any size of window', async () => {
    for (const [w, h] of [[800, 1100], [390, 780], [1180, 780], [1700, 900]]) {
        await size(w, h); await open('直排')
        for (let i = 0; i < 4; i++) {
            await page.evaluate(() => readextra.reader.viewer.next()); await wait(500)
            const cut = await page.evaluate(() => {
                const frame = document.querySelector('foliate-view').renderer.getContents()[0].doc.defaultView.frameElement, box = frame.parentElement.parentElement.getBoundingClientRect()
                const { left, top } = frame.getBoundingClientRect(), walk = frame.contentDocument.createTreeWalker(frame.contentDocument.body, NodeFilter.SHOW_TEXT), cut = []
                while (walk.nextNode()) { const range = new Range(); range.selectNodeContents(walk.currentNode); for (const r of range.getClientRects()) {
                    const l = r.left + left, t = r.top + top
                    if (l + r.width > box.left + 1 && l < box.right - 1 && (l < box.left - 1 || l + r.width > box.right + 1 || t < box.top - 1 || t + r.height > box.bottom + 1)) cut.push([Math.round(l), Math.round(t), Math.round(r.width), Math.round(r.height)])
                } }
                return cut
            })
            assert.deepEqual(cut, [], `${w}x${h} page ${i}`)
        }
    }
    await size(800, 1100)
})
await check('the place stays when scrolling is chosen and left again', async () => {
    await open('直排'); for (let i = 0; i < 3; i++) await swipe(...toRight)
    const at = await place()
    for (const flow of ['vertical', 'horizontal']) { await set({ flow }); await set({ flow: 'turn' }); assert.ok(Math.abs(await place() - at) < .06, `${flow}: ${at} became ${await place()}`) }
    await swipe(...toRight); assert.ok(await place() > at)
})
await check('lines that run downwards can be laid across: distances, punctuation and pages turn with them', async () => {
    const style = '<style>html{writing-mode:vertical-rl} .in{margin-top:3em;margin-right:1em} .box{height:12em;border-right:2px solid red} img{width:80px;height:40px}</style>'
    const shown = () => page.evaluate(() => {
        const doc = document.querySelector('foliate-view').renderer.getContents()[0].doc, { style, ...rest } = {}, look = q => { const e = doc.querySelector(q); return e && doc.defaultView.getComputedStyle(e) }
        const p = look('.in'), box = look('.box'), img = look('img')
        return { mode: look('body').writingMode, text: doc.querySelector('.in')?.textContent, p: p && [p.marginTop, p.marginLeft, p.marginRight].map(parseFloat), box: box && [box.width, box.borderTopWidth, box.borderRightWidth].map(parseFloat), img: img && [img.width, img.height], size: parseFloat(p?.fontSize), rtl: readextra.reader.viewer.rtl }
    })
    makeEpub(path.join(root, '改橫排.epub'), { title: '改橫排', dir: 'rtl', files, pages: [picture, `${style}<h1>第一章</h1><p class="in" id="in">﹁你好﹂︵一︶</p><p class="box" id="box">乙</p><img src="a.svg" alt=""/>${text(40, '甲')}`, `<h1>附錄</h1>${text(30, '乙')}`, picture, `${down}${text(20, '丙')}`] })
    await page.evaluate(() => { readextra.reader.close(); readextra.store.set({ seenLines: false }); return readextra.library.refresh?.() }); await page.waitForFunction(() => readextra.store.books.some(b => b.t === '改橫排' && b.iv), null, { timeout: 9000 })
    await open('改橫排'); await swipe(...toRight)
    const before = await shown(); assert.equal(before.mode, 'vertical-rl'); assert.equal(before.text, '﹁你好﹂︵一︶')
    // the book offers it once
    await page.click('.toast button', { timeout: 5000 }); await wait(700)
    const after = await shown(), em = after.size
    assert.equal(after.mode, 'horizontal-tb'); assert.equal(after.text, '「你好」（一）'); assert.equal(after.rtl, false)
    assert.deepEqual(after.p, [em, 3 * em, 0], 'what stood above and to the right'); assert.deepEqual(after.box, [12 * em, 2, 0]); assert.deepEqual(after.img, before.img)
    await open('改橫排'); await through(toLeft, toRight)
    // in the middle of a chapter, there and back
    await open('改橫排'); for (let i = 0; i < 3; i++) await swipe(...toLeft)
    const first = () => page.evaluate(() => readextra.reader.viewer.range.toString().trim().slice(0, 8)), words = await first(); assert.ok(words)
    const visible = () => page.evaluate(() => readextra.reader.viewer.range.toString())
    await page.evaluate(() => readextra.reader.openPanel('layout')); await page.click('.panel .choice:text-is("照原書直排")'); await wait(700)
    assert.equal(await page.evaluate(() => readextra.reader.viewer.rtl), true); assert.ok((await visible()).includes(words), `${words} is still in ${(await visible()).slice(0, 80)}`)
    const there = await first(); await page.click('.panel .choice:text-is("改成橫排")'); await wait(700); assert.ok((await visible()).includes(there), `${there} is still in ${(await visible()).slice(0, 80)}`)
    // a book that runs across has no such choice
    await open('橫排'); await page.evaluate(() => readextra.reader.openPanel('layout')); assert.equal(await page.locator('.panel .choice:text-is("改成橫排")').count(), 0); assert.equal(await page.locator('.toast').count(), 0)
    await page.evaluate(() => { readextra.store.setReader({ lines: 'book' }) })
})
await check('an older browser turns such pages sideways as well', async () => {
    await page.addInitScript(() => { const { supports } = CSS; CSS.supports = (name, ...rest) => !/^column-(wrap|height)$/.test(name) && supports.call(CSS, name, ...rest) })
    await page.reload(); await page.waitForFunction(() => globalThis.readextra?.store.books.length >= 3)
    await open('直排'); await swipe(...toRight); assert.equal(await page.evaluate(() => readextra.reader.viewer.stacked), true); await open('直排')
    await through(toRight, toLeft)
    await page.evaluate(() => { readextra.moved = []; const { animate } = Element.prototype; Element.prototype.animate = function (frames, options) { if (/view-transition/.test(options?.pseudoElement)) readextra.moved.push(frames.translate); return animate.call(this, frames, options) } })
    await open('直排'); await swipe(...toRight); await swipe(...toRight)
    // the new page comes from the left
    assert.deepEqual(await page.evaluate(() => readextra.moved.slice(-2)), [['0', '100%'], ['-100%', '0']])
})
assert.deepEqual(log.filter(line => /PAGEERROR/.test(line)), [])
console.log(`${passed} passed`)
await app.close()
