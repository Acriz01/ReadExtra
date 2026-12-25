// A finger turns the pages of every kind of book, fast or slow.
// Usage: ELECTRON=/path/to/electron BOOKS=/folder/with/test/books node tests/e2e-touch.mjs
import assert from 'node:assert/strict'
import { launch } from './run.mjs'

const { app, page } = await launch({ folders: [process.env.BOOKS], settings: { language: 'zh-Hant', style: 'plain', view: 'list', seenHint: true }, size: [800, 1100], android: true })
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 1100))
await page.waitForFunction(() => readextra.store.books.length >= 14 && readextra.store.books.every(b => b.iv), null, { timeout: 20000 })
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
/** `rest` lets the finger lie still before it leaves the glass. */
const swipe = async (from, to, rest) => {
    await touch('touchStart', from, 500)
    for (let i = 1; i <= 6; i++) { await touch('touchMove', from + (to - from) * i / 6, 500 + i); await page.waitForTimeout(14) }
    if (rest) { await page.waitForTimeout(200); await touch('touchMove', to + 1, 507) }
    await touch('touchEnd'); await page.waitForTimeout(650)
}
const place = () => page.evaluate(() => readextra.reader.viewer.location.fraction ?? 0)
const books = await page.evaluate(() => readextra.store.books.map(({ id, f, t }) => ({ id, f, t })))
let passed = 0
for (const { id, f, t } of books) {
    // one is broken on purpose, one has a single page
    if (/壞掉|讀書筆記/.test(t)) continue
    try {
        await page.evaluate(id => { readextra.reader.close(); readextra.library.openBook(readextra.store.get(id)) }, id)
        await page.waitForFunction(() => readextra.reader.viewer?.location && !readextra.reader.el.classList.contains('loading') && !document.querySelector('.opening'), null, { timeout: 9000 })
        await page.waitForTimeout(400)
        // books set in columns run from right to left
        const [on, back] = await page.evaluate(() => readextra.reader.viewer.rtl) ? [[150, 650], [650, 150]] : [[650, 150], [150, 650]]
        const first = await place()
        await swipe(...on); const second = await place(); assert.ok(second > first, 'the first swipe goes on')
        await swipe(...on); const third = await place(); assert.ok(third > second, 'so does the second')
        await swipe(...back); assert.ok(Math.abs(await place() - second) < 1e-6, 'back again')
        const [a, b] = on; await swipe(450, 450 + Math.sign(b - a) * 110, true); assert.ok(Math.abs(await place() - third) < 1e-6, 'a short, slow one')
        passed++; console.log('✓', f, t)
    } catch (error) { process.exitCode = 1; console.log('✗', f, t, error.message) }
}
console.log(`${passed} passed`)
await app.close()
