// Translation, editing, backup and sync in the real desktop app.
// Usage: ELECTRON=… FOREIGN=/folder/with/Alice.epub… [ENGINE=1 with real packs on the mock server] node tests/e2e-translate.mjs
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { launch } from './run.mjs'

const SERVER = process.env.MOCK ?? 'http://127.0.0.1:8890'
const base = mkdtempSync(path.join(tmpdir(), 'rx-tr-'))
const root = path.join(base, 'books')
cpSync(process.env.FOREIGN, root, { recursive: true })
let passed = 0
const only = process.argv[2]
const check = async (name, run) => {
    if (only && !name.includes(only)) return
    try { await run(); passed++; console.log('✓', name) }
    catch (error) { process.exitCode = 1; console.log('✗', name, '\n   ', String(error.stack ?? error).split('\n').slice(0, 7).join('\n    ')) }
}
const settings = { language: 'zh-Hant', translate: { server: SERVER + '/v1', registry: SERVER + '/registry.json' }, cloud: { mode: 'off', hosts: { sign: SERVER + '/auth', token: SERVER + '/token', revoke: SERVER + '/revoke', api: SERVER } } }
let { app, page, log, data } = await launch({ folders: [root], settings })
const wait = ms => page.waitForTimeout(ms)
const until = (fn, arg, timeout = 9000) => page.waitForFunction(fn, arg, { timeout })
const ready = () => until(() => readextra.store.books.length >= 3 && readextra.store.books.every(b => b.iv))
await ready()
const frame = () => page.frames().filter(f => f.url().startsWith('blob:')).at(-1)
const open = async title => {
    await page.evaluate(t => { readextra.reader.close(); readextra.library.openBook(readextra.store.books.find(b => b.t.includes(t))) }, title)
    await until(() => readextra.reader.viewer?.location && !readextra.reader.el.classList.contains('loading'))
    await wait(300)
}
const close = () => page.evaluate(() => readextra.reader.close())
const where = () => page.evaluate(() => readextra.reader.viewer.location)
/** A translator that only marks the text: quick, and every word can be traced. */
const fake = (id = 'fake', mark = '譯') => page.evaluate(async ([id, mark]) => {
    await readextra.plugins.install({ manifest: { id, name: id, main: 'm.js' }, files: { 'm.js': `readextra.translators.register({ id: 'x', name: '${id}', async translate({ texts, from, to }) { await new Promise(r => setTimeout(r, 60)); return texts.map(t => '${mark}' + [...t.replace(/\\\\s+/g, '')].map(() => '字').join('')) } })` } })
    await new Promise(r => setTimeout(r, 300))
    readextra.store.set({ translate: { ...readextra.store.settings.translate, service: id + '/x' } })
}, [id, mark])
const mode = async m => { await page.evaluate(m => readextra.reader.translate.setMode(m), m); await wait(200) }
const translated = n => until(n => readextra.reader.translate.translation.count >= n, n)

await fake()
await check('both languages: each paragraph is followed by its translation', async () => {
    await open('Alice')
    await page.click('.reader-top >> text=翻譯'); await page.click('.panel >> text=雙語對照')
    await translated(10); await wait(500)
    const { pairs, code, own } = await frame().evaluate(() => ({
        pairs: [...document.querySelectorAll('rx-tr')].map(el => [el.parentElement.localName, el.previousSibling?.textContent.length > 0]),
        code: document.querySelector('pre rx-tr'), own: [...document.querySelectorAll('p')].find(p => p.textContent.startsWith('這一段')).querySelector('rx-tr'),
    }))
    assert.ok(pairs.length >= 10 && pairs.every(([, ok]) => ok))
    assert.equal(code, null); assert.equal(own, null)
    await page.keyboard.press('Escape')
})
await check('places, bookmarks and highlights do not depend on the translation', async () => {
    await open('Alice')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0.55)); await wait(900)
    const { at } = await where()
    assert.doesNotMatch(at, /-1/)
    await frame().evaluate(() => {
        const p = [...document.querySelectorAll('p')].find(p => p.getBoundingClientRect().left >= 0), text = p.firstChild, range = document.createRange()
        range.setStart(text, 3); range.setEnd(text, 20)
        getSelection().removeAllRanges(); getSelection().addRange(range)
        document.dispatchEvent(new PointerEvent('pointerup'))
    })
    await page.click('.popup >> text=畫線'); await wait(300)
    const mark = await page.evaluate(() => readextra.store.state(readextra.reader.book.id).marks.at(-1))
    await mode('off'); await wait(600)
    const found = await page.evaluate(at => { const v = document.querySelector('foliate-view'), { anchor } = v.resolveNavigation(at); return anchor(v.renderer.getContents()[0].doc).toString() }, mark.at)
    assert.equal(found, mark.text)
    for (const m of ['off', 'both']) {
        await mode(m); await wait(700)
        await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(300)
        await page.evaluate(at => readextra.reader.viewer.goTo(at), at); await wait(500)
        assert.equal(await page.evaluate(at => readextra.reader.viewer.isShown(at), at), true, m)
    }
    await page.evaluate(() => { const { id } = readextra.reader.book; readextra.store.setState(id, { marks: [] }) })
})
for (const m of ['both', 'only']) await check(`turning pages through the whole book while it is translated (${m})`, async () => {
    await open('Alice')
    await mode(m)
    await page.evaluate(() => { readextra.reader.translate.translation.forget(); return readextra.reader.viewer.setTranslation(readextra.reader.translate.mode, readextra.reader.translate.translation) })
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(300)
    let last = -1, steps = 0
    for (; steps < 60; steps++) {
        const { fraction } = await where()
        assert.ok(fraction >= last - 0.02, `went back from ${last} to ${fraction} at step ${steps}`)
        if (fraction > 0.97) break
        last = fraction
        await page.evaluate(() => readextra.reader.viewer.next()); await wait(steps % 3 ? 220 : 700)
    }
    assert.ok(last > 0.6, 'reached ' + last)
})
await check('a page that begins in the middle of a paragraph stays there when the words change', async () => {
    await open('Alice')
    await mode('off')
    await page.evaluate(() => readextra.store.setReader({ fontSize: 34, pages: 'single' })); await open('Alice')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0.5)); await wait(500)
    const block = () => page.evaluate(() => { const { startContainer: n, startOffset } = readextra.reader.viewer.range; const all = [...n.ownerDocument.querySelectorAll('h2, p')]; const last = readextra.reader.viewer.range.endContainer, at = n => all.indexOf((n.nodeType === 1 ? n : n.parentElement).closest('h2, p')); return [at(n), +(startOffset / n.length).toFixed(2), at(last)] })
    const before = await block()
    assert.ok(before[1] > 0.1, 'the page should begin inside a paragraph')
    await page.evaluate(() => readextra.reader.translate.translation.forget()); await mode('only'); await wait(2500)
    const after = await block()
    assert.ok(after[0] <= before[0] && after[0] >= before[0] - 1 && after[2] >= before[0], `${before} → ${after}`)
    await page.evaluate(() => readextra.store.setReader({ fontSize: 20, pages: 'auto' }))
})
await check('translation only: the text itself changes, footnotes and code stay', async () => {
    await open('Alice'); await mode('only')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(1500)
    const text = await frame().evaluate(() => ({ all: document.body.innerText, link: document.querySelector('a[href="#n1"]').textContent, drop: document.querySelector('.drop').textContent }))
    assert.doesNotMatch(text.all, /Alice|Rabbit/); assert.match(text.all, /print\(i\)/); assert.equal(text.link, '1'); assert.equal(text.drop, '')
})
await check('the translation is kept in a file and used again after a restart', async () => {
    await open('Alice'); await mode('both'); await translated(12)
    await page.click('.reader-top >> text=翻譯'); await page.click('.panel >> text=先翻好整本書')
    await until(() => /存在這台裝置/.test(document.querySelector('.toast')?.textContent)); await page.keyboard.press('Escape')
    const { id, count } = await page.evaluate(() => ({ id: readextra.reader.book.id, count: readextra.reader.translate.translation.count }))
    await close()
    assert.ok(existsSync(path.join(data, 'library', `tr-${id}.json`)))
    await app.close();
    ({ app, page, log } = await launch({ data })); await ready(); await wait(600)
    // the service would now answer differently: nothing may be asked again
    await page.evaluate(() => { readextra.asked = 0; const { translate } = readextra.plugins; readextra.plugins.translate = function (...args) { readextra.asked++; return translate.apply(this, args) } })
    await page.evaluate(() => readextra.library.openBook(readextra.store.books.find(b => b.t.includes('Alice'))))
    await until(() => readextra.reader.viewer?.location); await wait(700)
    assert.equal(await page.evaluate(() => readextra.reader.translate.mode), 'both')
    assert.ok(await frame().evaluate(() => document.querySelectorAll('rx-tr').length) >= 4)
    for (let i = 0; i < 12; i++) { await page.evaluate(() => readextra.reader.viewer.next()); await wait(200) }
    assert.equal(await page.evaluate(() => readextra.asked), 0)
    assert.equal(await page.evaluate(() => readextra.reader.translate.translation.count), count)
})
await check('searching works while a translation is shown', async () => {
    await open('Alice'); await mode('both')
    await page.keyboard.press('Control+f'); await page.fill('.panel input', 'golden key'); await page.keyboard.press('Enter')
    await until(() => /^找到 \d+ 處$/.test(document.querySelector('.panel .hint').textContent))
    await page.locator('.found-list button').first().click(); await wait(900)
    const lit = await frame().evaluate(() => [...(CSS.highlights.get('rx-found') ?? [])].map(String))
    assert.deepEqual(lit, ['golden key'])
    await page.keyboard.press('Escape')
})
await check('reading aloud: the original, or the translation when only that is shown', async () => {
    await page.evaluate(async () => {
        const wav = `(() => { const n = 400, b = new DataView(new ArrayBuffer(44 + n * 2)); const w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 16000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true); return new Uint8Array(b.buffer) })()`
        await readextra.plugins.install({ manifest: { id: 'test-voice', name: 'test', main: 'm.js' }, files: { 'm.js': `readextra.voices.register({ id: 'v', name: 'v', lang: 'en', speak: () => ({ data: ${wav}, type: 'audio/wav' }) })` } })
        await new Promise(r => setTimeout(r, 300))
        readextra.store.set({ speech: { rate: 1, voice: 'test-voice/v' } })
        readextra.said = []
        const { speak } = readextra.plugins
        readextra.plugins.speak = function (id, text) { readextra.said.push(text); return speak.call(this, id, text) }
    })
    for (const [m, own, other] of [['both', /Alice|Rabbit/, /字/], ['only', /譯?字/, /Alice|Rabbit/]]) {
        await open('Alice'); await mode(m); await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(500)
        await page.evaluate(() => { readextra.said.length = 0; readextra.reader.startSpeech() })
        await until(() => readextra.said.length > 6)
        const said = await page.evaluate(() => readextra.said.join(' '))
        assert.match(said, own); assert.doesNotMatch(said, other)
        const lit = await frame().evaluate(() => [...(CSS.highlights.get('rx-speech') ?? [])].map(String).join())
        assert.ok(lit.length > 0); assert.match(lit, m === 'both' ? /[a-z]/ : /字/)
        await page.evaluate(() => readextra.reader.speech.stop())
    }
    await page.evaluate(() => readextra.plugins.remove('test-voice'))
})
await check('PDF: the translation stands beside the page and follows it', async () => {
    await open('Reading Habits')
    await page.click('.reader-top >> text=翻譯'); await page.click('.panel >> text=顯示譯文')
    await until(() => document.querySelectorAll('.translated p:not(.pending)').length >= 5)
    assert.match(await page.locator('.translated').innerText(), /第 1 頁[\s\S]*譯字/)
    await page.screenshot({ path: '/tmp/shots/t-pdf.png' })
    if (await page.evaluate(() => readextra.reader.viewer.pages) > 1) {
        await page.keyboard.press('PageDown')
        await until(() => /第 2 頁/.test(document.querySelector('.translated').innerText))
    }
    await page.click('.panel header .icon-btn'); await open('Reading Habits')
    assert.equal(await page.evaluate(() => readextra.reader.translate.mode), 'both')
})
await check('a selected phrase is translated on the spot', async () => {
    await open('Alice'); await mode('off')
    await page.evaluate(() => readextra.reader.viewer.goToFraction(0)); await wait(400)
    await frame().evaluate(() => {
        const text = document.querySelectorAll('p')[3].firstChild, range = document.createRange()
        range.setStart(text, 0); range.setEnd(text, 40)
        getSelection().removeAllRanges(); getSelection().addRange(range)
        document.dispatchEvent(new PointerEvent('pointerup'))
    })
    await page.click('.popup >> text=翻譯')
    await until(() => /譯字/.test(document.querySelector('.popup.text p')?.textContent))
    await page.screenshot({ path: '/tmp/shots/t-select.png' })
    await page.click('.popup >> text=關閉')
})
await check('a service that fails says so and leaves the book readable', async () => {
    await page.evaluate(async () => { await readextra.plugins.install({ manifest: { id: 'bad', name: 'bad', main: 'm.js' }, files: { 'm.js': `readextra.translators.register({ id: 'x', name: 'bad', translate() { throw new Error('quota') } })` } }); await new Promise(r => setTimeout(r, 300)); readextra.store.set({ translate: { ...readextra.store.settings.translate, service: 'bad/x' } }) })
    await open('猫'); await mode('both')
    await until(() => /quota/.test(document.querySelector('.toast')?.textContent))
    assert.match(await frame().evaluate(() => document.body.innerText), /吾輩/)
    await mode('off')
    await page.evaluate(() => { readextra.plugins.remove('bad'); readextra.store.set({ translate: { ...readextra.store.settings.translate, service: 'fake/x' } }) })
})
await check('deleting a book deletes its translation', async () => {
    await close()
    cpSync(path.join(root, 'Alice.epub'), path.join(root, 'Second.epub'))
    await until(() => readextra.store.books.filter(b => b.t.includes('Alice')).length === 2)
    const id = await page.evaluate(async () => { const b = readextra.store.books.find(b => b.p.includes('Second')); readextra.library.openBook(b); return b.id })
    await until(() => readextra.reader.viewer?.location); await wait(300); await mode('both'); await translated(5); await close()
    assert.ok(existsSync(path.join(data, 'library', `tr-${id}.json`)))
    rmSync(path.join(root, 'Second.epub'))
    await until(id => !readextra.store.get(id), id); await wait(300)
    assert.ok(!existsSync(path.join(data, 'library', `tr-${id}.json`)))
})
// ---- editing a book, backup and sync ------------------------------------
const call = (what, body) => fetch(SERVER + what, body && { method: 'POST', body: JSON.stringify(body) }).then(r => r.json())
/** Google's page is answered by the mock server; the browser is played by this. */
const signIn = async (app, page) => {
    await app.evaluate(({ shell }) => { shell.openExternal = async url => { await fetch(url) } })
    await page.evaluate(() => { readextra.cloud.drive.account = { id: 'client', secret: 'secret' }; return readextra.cloud.drive.connect('done') })
}
// with app/packs present ("npm run packs"); the engine itself is at work here
await check('Chinese, English and Japanese are translated without any download', async () => {
    const list = await page.evaluate(() => fetch('/mt/packs/packs.json').then(r => r.json()))
    if (!list.length) return console.log('   (no packs in app/packs: skipped)')
    await fetch(SERVER + '/log')
    const said = await page.evaluate(async () => {
        const { packs } = readextra, { translateHere } = readextra
        const out = { missing: [] }
        for (const [from, to] of [['en', 'zh-Hant'], ['en', 'zh-Hans'], ['zh-Hant', 'en'], ['zh-Hans', 'en'], ['ja', 'zh-Hant'], ['ja', 'zh-Hans'], ['ja', 'en']]) out.missing.push((await packs.missing(from, to)).length)
        out.trad = (await translateHere(['The library opens at nine and the dragon reads a book.'], { from: 'en', to: 'zh-Hant' }))[0]
        out.simp = (await translateHere(['The library opens at nine and the dragon reads a book.'], { from: 'en', to: 'zh-Hans' }))[0]
        out.fromTrad = (await translateHere(['圖書館九點開門。'], { from: 'zh-Hant', to: 'en' }))[0]
        out.jaTrad = (await translateHere(['図書館は九時に開きます。'], { from: 'ja', to: 'zh-Hant' }))[0]
        out.jaSimp = (await translateHere(['図書館は九時に開きます。'], { from: 'ja', to: 'zh-Hans' }))[0]
        const [again, japanese] = await Promise.all([
            translateHere(['The library opens at nine and the dragon reads a book.'], { from: 'en', to: 'zh-Hant' }),
            translateHere(['図書館は九時に開きます。'], { from: 'ja', to: 'en' }),
        ])
        out.enAgain = again[0]
        out.japanese = japanese[0]
        out.fromSimp = (await translateHere(['图书馆九点开门。'], { from: 'zh-Hans', to: 'en' }))[0]
        return out
    })
    assert.deepEqual(said.missing, [0, 0, 0, 0, 0, 0, 0])
    assert.match(said.jaTrad, /圖書館/); assert.match(said.jaSimp, /图书馆/); assert.doesNotMatch(said.jaTrad, /[ぁ-ん]/)
    assert.match(said.trad, /圖書館/); assert.match(said.simp, /图书馆/); assert.doesNotMatch(said.simp, /[圖書館開點讀龍]/)
    assert.equal(said.enAgain, said.trad); assert.match(said.japanese, /library/i)
    assert.match(said.fromTrad, /library/i); assert.equal(said.fromTrad, said.fromSimp)
})
await check('other languages are downloaded from the place open to everybody, and checked', async () => {
    if (!(await fetch(SERVER + '/registry.json').then(r => r.json())).models?.['fr-en']) return console.log('   (no packs on the stand-in server: skipped)')
    await fetch(SERVER + '/set', { method: 'POST', body: JSON.stringify({ damage: true }) })
    const failed = await page.evaluate(async () => { const [pack] = await readextra.packs.missing('fr', 'zh-Hant'); return readextra.packs.download(pack).then(() => 'ok', e => e.message) })
    assert.notEqual(failed, 'ok'); await fetch(SERVER + '/set', { method: 'POST', body: JSON.stringify({ damage: false }) })
    const text = await page.evaluate(async () => {
        const list = await readextra.packs.missing('fr', 'zh-Hant')
        if (list.length !== 1) throw new Error('packs: ' + list.length)
        await readextra.packs.download(list[0])
        return (await readextra.translateHere(['La bibliothèque ouvre à neuf heures.'], { from: 'fr', to: 'zh-Hant' }))[0]
    })
    assert.match(text, /圖書館/)
    // what the app brought along stays, whatever is removed
    await page.evaluate(() => { for (const pack of readextra.packs.installed.filter(p => !p.builtIn)) readextra.packs.remove(pack) })
    assert.ok(await page.evaluate(() => readextra.packs.installed.every(p => p.builtIn)))
})
await check('title, author and cover change in the reader, never in the file', async () => {
    await close()
    const file = path.join(root, 'Alice.epub'), before = readFileSync(file)
    await page.evaluate(() => { const b = readextra.store.books.find(b => b.t.includes('Alice')); readextra.library.edit(b) })
    await page.fill('.edit-fields input >> nth=0', '愛麗絲夢遊仙境'); await page.fill('.edit-fields input >> nth=1', '路易斯・卡羅')
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.edit-side .btn')])
    await chooser.setFiles(new URL('../assets/icon.png', import.meta.url).pathname); await wait(500)
    await page.screenshot({ path: '/tmp/shots/t-edit.png' })
    await page.click('.edit-fields button[type=submit]'); await wait(400)
    const book = () => page.evaluate(() => { const b = readextra.store.books.find(b => b.p.includes('Alice.epub')); return { t: b.t, a: b.a, c: b.c, own: b.own, ownCover: b.ownCover, iv: b.iv } })
    let now = await book()
    assert.deepEqual([now.t, now.a, now.own, now.ownCover], ['愛麗絲夢遊仙境', '路易斯・卡羅', true, true]); assert.ok(now.c > 0)
    assert.ok(readFileSync(file).equals(before), 'the file was changed')
    await page.fill('.search input', '夢遊'); await wait(100); assert.equal(await page.locator('.book').count(), 1); await page.fill('.search input', '')
    // read again by the indexer: what was typed stays
    await page.evaluate(() => { const b = readextra.store.books.find(b => b.p.includes('Alice.epub')); readextra.store.update(b.id, { iv: 0 }); return readextra.library.refresh(true) })
    await page.keyboard.press('F5'); await until(() => readextra.store.books.every(b => b.iv)); await wait(300)
    now = await book(); assert.equal(now.t, '愛麗絲夢遊仙境'); assert.ok(now.c > 0)
    await page.evaluate(() => { const b = readextra.store.books.find(b => b.p.includes('Alice.epub')); readextra.library.edit(b) })
    await page.click('.sheet >> text=還原'); await until(() => readextra.store.books.find(b => b.p.includes('Alice.epub')).t === 'Alice in Wonderland')
    now = await book(); assert.equal(now.own, undefined); assert.equal(now.c, 0)
})
await check('nothing goes online while backup is off', async () => {
    await call('/log')
    await page.evaluate(() => readextra.cloud.soon(0)); await wait(300)
    assert.deepEqual(await call('/log'), [])
})
await check('sign-in, and two devices that keep in step through Google Drive', async () => {
    await call('/set', { files: undefined })
    const rootB = path.join(base, 'phone'); mkdirSync(rootB)
    // the same file under another name, and one the computer does not have
    cpSync(path.join(root, 'Alice.epub'), path.join(rootB, '別的檔名.epub')); writeFileSync(path.join(rootB, 'only-here.txt'), 'Chapter 1\nA book that is only on this device.')
    const b = await launch({ folders: [rootB], settings: { ...settings, cloud: { ...settings.cloud, mode: 'sync' } } })
    try {
        await b.page.waitForFunction(() => readextra.store.books.length === 2 && readextra.store.books.every(b => b.iv))
        await page.evaluate(() => readextra.cloud.set({ mode: 'sync' }))
        await signIn(app, page); await signIn(b.app, b.page)
        assert.equal(await page.evaluate(() => readextra.cloud.drive.account.email), 'reader@example.com')
        const run = p => p.evaluate(() => readextra.cloud.run())
        const book = (p, what) => p.evaluate(what => { const { store } = readextra, b = store.books.find(b => b.p.includes(what)); return { ...b, state: store.state(b.id), shelves: (b.sh ?? []).map(id => store.shelves.find(s => s.id === id)?.name) } }, what)
        await open('Alice'); await mode('off')
        await page.evaluate(() => readextra.reader.viewer.goToFraction(0.7)); await wait(400); await page.click('.reader-top >> text=書籤'); await wait(200); await close()
        await page.evaluate(() => { const { store } = readextra, b = store.books.find(b => b.p.includes('Alice')); store.setFavourite([b.id], true); store.setShelf([b.id], store.addShelf('童話').id, true); store.edit(b.id, { title: '愛麗絲', author: '卡羅' }) })
        await run(page); await run(b.page)
        const here = await book(page, 'Alice'); let there = await book(b.page, '別的檔名')
        assert.equal(there.state.at, here.state.at); assert.equal(there.state.bookmarks.length, 1)
        assert.deepEqual([there.t, there.a, there.fav, there.shelves], ['愛麗絲', '卡羅', true, ['童話']])
        assert.equal((await b.page.evaluate(() => readextra.store.books.length)), 2, 'no book was added or removed')
        // back the other way, with a removed bookmark
        await b.page.evaluate(() => { const { store } = readextra, b = store.books.find(b => b.p.includes('別的檔名')); store.dropNote(b.id, 'bookmarks', store.state(b.id).bookmarks[0].at); store.setState(b.id, { at: 'epubcfi(/6/2!/4/4/1:0)', f: 0.05, last: Date.now() + 1000 }) })
        await run(b.page); await run(page)
        const back = await book(page, 'Alice'); assert.equal(back.state.f, 0.05); assert.equal(back.state.bookmarks, undefined)
        // a book that disappears on one device stays on the other
        rmSync(path.join(rootB, '別的檔名.epub')); await b.page.evaluate(() => readextra.library.refresh(true)); await run(b.page); await run(page)
        assert.equal((await book(page, 'Alice')).state.f, 0.05); assert.ok(existsSync(path.join(root, 'Alice.epub')))
        const names = (await call('/names')).map(([name]) => name)
        assert.ok(names.every(name => name === 'ReadExtra' || /^readextra-device-\w+\.json$/.test(name)), names.join())
    } finally { await b.app.close() }
})
await check('a book open here asks before jumping to the place reached elsewhere', async () => {
    await open('愛麗絲')
    const at = (await where()).at
    await page.evaluate(async () => {
        const key = readextra.reader.book.id, { store } = readextra, b = store.get(key)
        const place = readextra.cloud.place
        await place.write('readextra-device-zzzzzz.json', new TextEncoder().encode(JSON.stringify({ books: { [b.k]: { size: b.s, name: 'x', read: { at: 'epubcfi(/6/6!/4/8/1:0)', f: 0.8, time: Date.now() + 5000 } } }, shelves: {} })))
        await readextra.cloud.run()
    })
    assert.match(await page.locator('.toast').innerText(), /80%/); assert.equal((await where()).at, at)
    await page.click('.toast button'); await wait(900)
    assert.ok((await where()).fraction > 0.6); await close()
})
await check('an expired sign-in is said once and loses nothing', async () => {
    await call('/set', { revoke: true })
    const result = await page.evaluate(async () => { readextra.store.setFavourite([readextra.store.books[0].id], true); return readextra.cloud.run().then(() => 'ok', e => e.code) })
    assert.equal(result, 'expired'); assert.match(await page.locator('.toast').innerText(), /重新登入/)
})
await check('backup into a folder, restore, and undo', async () => {
    const folder = path.join(base, 'My Drive'); mkdirSync(folder)
    await page.evaluate(folder => readextra.cloud.set({ mode: 'backup', where: 'folder', folder }), folder)
    await page.evaluate(() => { const { store } = readextra, b = store.books.find(b => b.p.includes('Alice')); store.setState(b.id, { at: 'epubcfi(/6/4!/4/4/1:0)', f: 0.44, last: Date.now() }) })
    await page.evaluate(() => readextra.cloud.run())
    const files = readdirSync(folder); assert.equal(files.filter(f => /^readextra-backup-\w+-\d{4}-\d\d-\d\d\.json$/.test(f)).length, 1)
    assert.doesNotMatch(readFileSync(path.join(folder, files.find(f => f.includes('backup'))), 'utf8'), /secret|refresh|plugin/i)
    const progress = () => page.evaluate(() => { const { store } = readextra; return store.state(store.books.find(b => b.p.includes('Alice')).id).f })
    await page.evaluate(() => { const { store } = readextra, b = store.books.find(b => b.p.includes('Alice')); store.clearProgress(b.id); store.edit(b.id, { title: 'wrong', author: '' }) })
    await page.click('.side >> text=設定'); await page.click('.sheet >> text=進階'); await page.click('.sheet >> text=備份與同步'); await wait(200)
    await page.screenshot({ path: '/tmp/shots/t-cloud.png' })
    await page.locator('.sheet').last().locator('.btn', { hasText: '還原' }).click(); await page.locator('.sheet').last().locator('.menu-item').first().click(); await page.click('.sheet .btn.primary >> text=還原'); await wait(400)
    assert.equal(await progress(), 0.44); assert.equal(await page.evaluate(() => readextra.store.books.find(b => b.p.includes('Alice')).t), '愛麗絲')
    await page.click('.toast button'); await wait(200)
    assert.equal(await progress(), undefined)
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
})
await check('closing right after reading sends the place, and a new computer gets it by itself', async () => {
    for (const mode of ['sync', 'backup']) {
        const base2 = path.join(base, 'leave-' + mode), folder = path.join(base2, 'cloud'), one = path.join(base2, 'one'), two = path.join(base2, 'two')
        for (const dir of [folder, one, two]) mkdirSync(dir, { recursive: true })
        cpSync(path.join(root, 'Alice.epub'), path.join(one, 'Alice.epub')); cpSync(path.join(root, 'Alice.epub'), path.join(two, '另一個名字.epub'))
        const start = async (books, more) => { const it = await launch({ folders: [books], settings: { ...settings, cloud: { mode, where: 'folder', folder } }, ...more }); await it.page.waitForFunction(() => readextra.store.books.length === 1 && readextra.store.books[0].iv); return it }
        const place = p => p.evaluate(() => readextra.store.state(readextra.store.books[0].id).f)
        const a = await start(one); await wait(2500)
        await a.page.evaluate(() => readextra.library.openBook(readextra.store.books[0])); await a.page.waitForFunction(() => readextra.reader.viewer?.location); await wait(300)
        await a.page.evaluate(() => readextra.reader.viewer.goToFraction(0.6)); await wait(500)
        const read = await place(a.page); assert.ok(read > .4, String(read))
        const began = Date.now(); await a.app.close(); assert.ok(Date.now() - began < 5000, 'closing takes ' + (Date.now() - began))
        const sent = readdirSync(folder).filter(name => name.endsWith('.json')); assert.equal(sent.length, 1)
        assert.equal(Object.values(JSON.parse(readFileSync(path.join(folder, sent[0]), 'utf8')).books)[0].read.f, read)
        const b = await start(two)
        try {
            if (mode === 'sync') await b.page.waitForFunction(f => readextra.store.state(readextra.store.books[0].id).f === f, read, { timeout: 6000 })
            else {
                await wait(2500); assert.equal(await place(b.page), undefined)
                await b.page.evaluate(async () => { const { cloud } = readextra; await cloud.restore((await cloud.backups()).find(copy => !copy.own).name) }); assert.equal(await place(b.page), read)
            }
        } finally { await b.app.close() }
    }
})
await check('no unexpected errors', async () => { assert.deepEqual(log.filter(l => /PAGEERROR/.test(l)), []) })
await app.close()
rmSync(base, { recursive: true, force: true })
console.log(`${passed} passed`)
