// Looks at every style, light and dark: can the words be read, is every book
// one card, does nothing lie on top of its neighbour?
// Usage: ELECTRON=/path/to/electron BOOKS=/folder/with/test/books node tests/e2e-styles.mjs [part of a name]
import assert from 'node:assert/strict'
import { launch } from './run.mjs'

let passed = 0
const only = process.argv[2]
const check = async (name, run) => {
    if (only && !name.includes(only)) return
    try { await run(); passed++; console.log('✓', name) }
    catch (error) { process.exitCode = 1; console.log('✗', name, '\n   ', String(error.stack ?? error).split('\n').slice(0, 14).join('\n    ')) }
}
const { app, page, log } = await launch({ folders: [process.env.BOOKS], settings: { language: 'zh-Hant', style: 'plain', appearance: 'light', view: 'grid', seenHint: true }, size: [1100, 800] })
const wait = ms => page.waitForTimeout(ms)
const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]).then(() => wait(250))
await page.waitForFunction(() => readextra.store.books.length >= 14 && readextra.store.books.every(b => b.iv), null, { timeout: 20000 })
await page.evaluate(() => {
    const { store, library } = readextra
    // light covers and dark ones
    store.books.forEach((book, i) => store.setState(book.id, { at: 'x', f: i % 2 ? .37 : .96, last: Date.now() - i * 1000 }))
    store.addShelf('科幻', '#3b7ddd'); store.addShelf('一個名字很長很長的書庫標籤')
    library.go({ view: 'all' })
})
await page.addStyleTag({ content: '*{transition:none!important;animation:none!important} .toast{display:none!important} .no-text *{color:transparent!important;text-shadow:none!important} .no-text svg{opacity:0!important}' })
const styles = await page.evaluate(() => readextra.styles)
const looks = styles.flatMap(style => ['light', 'dark'].map(look => [style, look]))
const scenes = {
    grid: () => { const { store, library } = readextra; library.stopSelecting(); store.set({ view: 'grid' }); library.go({ view: 'all' }) },
    list: () => { const { store, library } = readextra; library.stopSelecting(); store.set({ view: 'list' }); library.go({ view: 'all' }) },
    folders: () => { readextra.library.stopSelecting(); readextra.library.go({ view: 'folders' }) },
    choosing: () => { const { store, library } = readextra; store.set({ view: 'grid' }); library.go({ view: 'all' }); library.startSelecting() },
    settings: () => { readextra.library.stopSelecting(); readextra.library.openSettings() },
}

/** The letters are taken away and the ground below each of them is measured. */
await check('the words can be read in every style, light and dark', async () => {
    const poor = []
    for (const [style, look] of looks) for (const [scene, run] of Object.entries(scenes)) {
        await page.evaluate(([style, look]) => { document.querySelector('.scrim .icon-btn')?.click(); readextra.look(style, look) }, [style, look])
        await page.evaluate(run); await page.mouse.move(1099, 799); await wait(60)
        const words = await page.evaluate(() => {
            const words = [], walk = document.createTreeWalker(document.querySelector('.sheet') ?? document.querySelector('.library'), NodeFilter.SHOW_TEXT)
            while (walk.nextNode()) {
                const node = walk.currentNode, el = node.parentElement
                if (!node.data.trim() || el.closest('.cover')) continue
                const range = document.createRange(); range.selectNodeContents(node)
                const { x, y, width, height, right, bottom } = range.getBoundingClientRect()
                if (width < 3 || y < 0 || bottom > innerHeight || right > innerWidth) continue
                const hit = document.elementFromPoint(x + width / 2, y + height / 2)
                if (!hit || !(el.contains(hit) || hit.contains(el))) continue
                const { color, fontSize, fontWeight } = getComputedStyle(el)
                words.push({ x, y, width, height, color, large: parseFloat(fontSize) >= 18.5 || +fontWeight >= 600 && parseFloat(fontSize) >= 17, text: node.data.trim().slice(0, 14) })
            }
            document.documentElement.classList.add('no-text')
            return words
        })
        const picture = (await page.screenshot()).toString('base64')
        poor.push(...await page.evaluate(async ([words, picture, where]) => {
            document.documentElement.classList.remove('no-text')
            const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + picture)).blob())
            const pen = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true }); pen.drawImage(image, 0, 0)
            const by = image.width / innerWidth
            const probe = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
            const light = ([r, g, b]) => { const f = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b) }
            const poor = []
            for (const { x, y, width, height, color, large, text } of words) {
                probe.clearRect(0, 0, 1, 1); probe.fillStyle = color; probe.fillRect(0, 0, 1, 1)
                const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data, part = a / 255
                const { data } = pen.getImageData(Math.round(x * by), Math.round(y * by), Math.max(2, Math.round(width * by)), Math.max(2, Math.round(height * by)))
                const ratios = []
                for (let i = 0; i < data.length; i += 4 * 7) {
                    const ground = [data[i], data[i + 1], data[i + 2]], p = light(ground), q = light([r, g, b].map((v, k) => v * part + ground[k] * (1 - part)))
                    ratios.push((Math.max(p, q) + .05) / (Math.min(p, q) + .05))
                }
                ratios.sort((a, b) => a - b)
                const ratio = ratios[Math.floor(ratios.length * .12)]
                if (ratio < (large ? 3 : 4.1)) poor.push(`${where}: ${text} ${ratio.toFixed(2)}`)
            }
            return poor
        }, [words, picture, `${style} ${look} ${scene}`]))
    }
    await page.evaluate(() => document.querySelector('.scrim .icon-btn')?.click())
    assert.deepEqual(poor, [])
})

await check('on a phone nothing in the line above the books lies on something else, and books are in sight', async () => {
    const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]), before = await page.evaluate(() => [innerWidth, innerHeight]), wrong = []
    await size(400, 820); await wait(400); await page.evaluate(() => { readextra.library.stopSelecting(); readextra.store.set({ view: 'grid' }); readextra.library.go({ view: 'all' }) })
    for (const [style, look] of looks) {
        await page.evaluate(([style, look]) => readextra.look(style, look), [style, look]); await wait(60)
        wrong.push(...await page.evaluate(where => {
            const boxes = [...document.querySelectorAll('.title-row > *')].map(el => [el, el.getBoundingClientRect()]).filter(([el, b]) => b.width > 1 && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)').sort((a, b) => a[1].x - b[1].x)
            const out = boxes.slice(1).filter(([, b], i) => b.left < boxes[i][1].right - 1).map(([el]) => `${where}: ${el.textContent.trim()} lies on its neighbour`)
            const book = document.querySelector('.canvas .book').getBoundingClientRect(); if (book.bottom > innerHeight * .8) out.push(`${where}: the first books end at ${Math.round(book.bottom)}`)
            return out
        }, `${style} ${look}`))
    }
    await size(...before); await wait(400); assert.deepEqual(wrong, [])
})

await check('the picker shows eight named groups, each with at least two styles', async () => {
    const groups = await page.evaluate(() => { readextra.library.openStyles(); const out = []; for (const el of document.querySelector('.styles').children) el.tagName === 'H3' ? out.push([el.textContent, 0]) : el.matches('.style-card') && out.at(-1)[1]++; document.querySelector('.scrim .icon-btn').click(); return out })
    assert.deepEqual(groups.map(g => g[1]), [3, 6, 6, 9, 5, 4, 3, 2]); assert.ok(groups.every(([name]) => name && !name.includes('styles.')))
})

/** Cover and title lie inside one card, and the cards keep apart. */
const cards = () => page.evaluate(() => {
    const wrong = [], boxes = [...document.querySelectorAll('.canvas .book')].map(el => [el, el.getBoundingClientRect()])
    for (const [el, box] of boxes) {
        const { backgroundColor, backgroundImage } = getComputedStyle(el)
        if (backgroundImage === 'none' && /, 0\)$/.test(backgroundColor)) wrong.push('no ground')
        for (const part of ['.cover', '.about strong', '.about .author', '.more']) {
            const r = el.querySelector(part)?.getBoundingClientRect()
            if (r?.height && (r.top < box.top - .5 || r.bottom > box.bottom + .5 || r.left < box.left - .5 || r.right > box.right + .5)) wrong.push(`${part} leaves the card of ${el.innerText.slice(0, 12)}`)
        }
        const cover = el.querySelector('.cover').getBoundingClientRect(), name = el.querySelector('.about strong').getBoundingClientRect()
        if (el.parentElement.classList.contains('grid') && name.top < cover.bottom) wrong.push('the title lies on the cover')
    }
    for (const [i, [, a]] of boxes.entries()) for (const [, b] of boxes.slice(i + 1))
        if (a.left < b.right + 3 && b.left < a.right + 3 && a.top < b.bottom + 3 && b.top < a.bottom + 3) { wrong.push('two cards touch'); break }
    const { scrollWidth, clientWidth } = document.querySelector('.shelf')
    if (scrollWidth > clientWidth) wrong.push('too wide')
    return [...new Set(wrong)]
})
await check('every book is one card with its title, in every style, as covers and as a list', async () => {
    for (const [w, h] of [[1100, 800], [390, 780]]) {
        await size(w, h)
        for (const [style, look] of looks) for (const scene of ['grid', 'list']) {
            await page.evaluate(([style, look]) => readextra.look(style, look), [style, look])
            await page.evaluate(scenes[scene])
            assert.deepEqual(await cards(), [], `${style} ${look} ${scene} ${w}`)
        }
    }
    await size(1100, 800)
})
await check('every style shows how far a book has been read, and more for the one read further', async () => {
    for (const [style, look] of looks) for (const scene of ['grid', 'list']) {
        await page.evaluate(([style, look]) => readextra.look(style, look), [style, look]); await page.evaluate(scenes[scene])
        const parts = await page.evaluate(() => [...document.querySelectorAll('.canvas .book')].slice(0, 6).map(el => {
            const bar = el.querySelector('.read-bar'), i = bar.querySelector('i'), { width, height } = i.getBoundingClientRect(), s = getComputedStyle(i)
            return [bar.ariaValueNow, width, height, s.transform === 'none' ? width : +s.transform.split(/[(,]/)[2]]
        }))
        const less = parts.find(p => p[0] === '37'), more = parts.find(p => p[0] === '96')
        assert.ok(parts.every(([, w, h]) => w > 1.5 && h > 1.5), `${style} ${look} ${scene}: seen`); assert.ok(more[3] > less[3], `${style} ${look} ${scene}: ${less} ${more}`)
    }
})
await check('the side list can be put away, stays away, and leaves more room for books', async () => {
    await page.evaluate(() => readextra.look('glass', 'light')); await page.evaluate(scenes.grid)
    const columns = () => page.evaluate(() => new Set([...document.querySelectorAll('.canvas .book')].map(el => el.style.left)).size)
    const before = await columns()
    assert.equal(await page.locator('.side').isVisible(), true); assert.equal(await page.locator('.show-side').isVisible(), false)
    await page.click('.hide-side'); await wait(150)
    assert.equal(await page.locator('.side').isVisible(), false); assert.ok(await columns() > before); assert.deepEqual(await cards(), [])
    assert.equal(await page.evaluate(() => readextra.store.settings.side), 'shut')
    // a narrow window has its drawer, with or without the list
    await size(390, 780); assert.equal(await page.locator('.show-side').isVisible(), false)
    await page.click('.bar >> text=選單'); await wait(100); assert.equal(await page.locator('.side').isVisible(), true); assert.equal(await page.locator('.hide-side').isVisible(), false)
    await page.keyboard.press('Escape'); await size(1100, 800)
    assert.equal(await page.locator('.side').isVisible(), false)
    await page.click('.show-side'); await wait(150)
    assert.equal(await page.locator('.side').isVisible(), true); assert.equal(await columns(), before)
})
await check('the plus beside "by folder" adds a folder', async () => {
    await page.evaluate(() => { globalThis.asked = 0 })
    await app.evaluate(({ dialog }) => { globalThis.shown = 0; dialog.showOpenDialog = async () => { globalThis.shown++; return { canceled: true, filePaths: [] } } })
    await page.click('.nav-with [aria-label=新增資料夾]'); await wait(200)
    assert.equal(await app.evaluate(() => globalThis.shown), 1)
    await page.click('.nav-with >> text=按資料夾'); await page.click('.title-row >> text=新增資料夾'); await wait(200)
    assert.equal(await app.evaluate(() => globalThis.shown), 2)
})
await check('no unexpected errors', async () => assert.deepEqual(log.filter(line => !/iframe which has both|壞掉的書/.test(line)), []))
console.log(`${passed} passed`)
await app.close()
