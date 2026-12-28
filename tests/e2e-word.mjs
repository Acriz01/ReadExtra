// Word files: numbers of lists, notes, formulas, tables, pictures, links; old and new kind.
// Usage: ELECTRON=/path/to/electron node tests/e2e-word.mjs
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { launch } from './run.mjs'
import { makeWord, p, r } from './make-word.mjs'

const root = mkdtempSync(path.join(tmpdir(), 'rx-word-'))
makeWord(path.join(root, '測試.docx'))
makeWord(path.join(root, '~$測試.docx'))
makeWord(path.join(root, '直式.docx'), Array.from({ length: 40 }, (_, i) => p(`第${i}段。直式的文件從右邊讀起，和印出來的一樣。`)), { vertical: true })
makeWord(path.join(root, '小說.docx'), [1, 2, 3].flatMap(n => [p(`第${'一二三'[n - 1]}章 出發`), ...Array.from({ length: 12 }, (_, i) => p(`這是第 ${n} 章的第 ${i} 段。`))]))
copyFileSync(new URL('./fixtures/old.doc', import.meta.url), path.join(root, '舊版.doc'))
// a document with a password is a store with other files in it
const locked = readFileSync(path.join(root, '舊版.doc')), at = locked.indexOf(Buffer.from('WordDocument', 'utf16le')), name = Buffer.from('EncryptedPackage\0', 'utf16le')
name.copy(locked, at); locked.writeUInt16LE(name.length, at + 64); writeFileSync(path.join(root, '有密碼.doc'), locked)

const { app, page, log } = await launch({ folders: [root], settings: { language: 'zh-Hant', style: 'plain', view: 'list', seenHint: true, seenLines: true }, size: [900, 900] })
await page.waitForFunction(() => readextra.store.books.length >= 5 && readextra.store.books.every(b => b.iv), null, { timeout: 20000 })
const wait = ms => page.waitForTimeout(ms)
// as on Windows, where "x://y" is a place on drive X
await page.evaluate(() => { const Real = URL; globalThis.URL = class extends Real { constructor(url, base) { super(url, /^[a-z]:/i.test(base ?? '') ? 'file:///X:/.//x/' : base); if (/^[a-z]:/i.test(String(url))) throw new Error('a drive, not an address') } } })
const open = async title => {
    await page.evaluate(title => { readextra.reader.close(); readextra.library.openBook(readextra.store.books.find(b => b.t === title)) }, title)
    await page.waitForFunction(() => document.querySelector('.reader .message') || readextra.reader.viewer?.location && !document.querySelector('.opening'), null, { timeout: 9000 }); await wait(300)
}
const chapter = index => page.evaluate(async index => {
    const doc = await readextra.reader.viewer.book.sections[index].createDocument(), text = e => e?.textContent.replace(/\s+/g, ' ').trim()
    return { all: text(doc.body), ps: [...doc.querySelectorAll('p')].map(text), html: doc.body.innerHTML }
}, index)
const toc = () => page.evaluate(() => { const flat = (list, depth = 0) => list.flatMap(({ label, subitems }) => [[depth, label], ...flat(subitems ?? [], depth + 1)]); return flat(readextra.reader.viewer.book.toc) })
let passed = 0
const check = async (name, run) => {
    try { await run(); passed++; console.log('✓', name) }
    catch (error) { process.exitCode = 1; console.log('✗', name, '\n   ', String(error.stack ?? error).split('\n').slice(0, 14).join('\n    ')) }
}
await check('they stand in the library under the name of the file', async () => {
    assert.deepEqual((await page.evaluate(() => readextra.store.books.map(b => [b.t, b.f, b.a]))).sort((a, b) => a[0] < b[0] ? -1 : 1).filter(b => b[0] === '測試' || b[0] === '舊版'), [['測試', 'WORD', '林小明'], ['舊版', 'WORD', '']])
    assert.equal(await page.evaluate(() => readextra.store.books.length), 5)
})
await check('text, headings, numbers, notes, ruby and formulas', async () => {
    await open('測試'); assert.deepEqual(await toc(), [[0, '緒論'], [0, '圖表'], [1, '小節']])
    const first = await chapter(0), second = await chapter(1)
    assert.match(first.all, /測試文件/)
    for (const line of ['一、研究背景', '(一) 現況', '(二) 問題', '二、研究方法', '(一) 資料', '● 點']) assert.ok(second.ps.includes(line), `${line} in ${second.ps}`)
    assert.match(second.html, /<b>粗體<\/b>/); assert.match(second.html, /font-size:1\.50em[^>]*>大字/); assert.match(second.html, /<ruby>注<rt>ㄓㄨˋ<\/rt><\/ruby>/); assert.match(second.html, /text-indent:2\.00em/)
    assert.doesNotMatch(second.all, /看不見|刪掉的/); assert.match(second.all, /1\. 註腳的內容$/)
    assert.match(second.html, /<mfrac>.*<msqrt>.*<msup>/s)
})
await check('table, picture, text box and links', async () => {
    const third = await chapter(2)
    assert.match(third.html, /<td colspan="2" style="background:#1F3864;color:#fff">/); assert.match(third.html, /<td rowspan="2">/); assert.match(third.html, /class="lined whole"/)
    assert.equal(third.all.match(/框裡的字/g).length, 1); assert.match(third.html, /href="https:\/\/example\.org\/a"[^>]*>網站/)
    await page.evaluate(() => readextra.reader.viewer.goTo('2')); await wait(600)
    const shown = await page.evaluate(() => { const doc = document.querySelector('foliate-view').renderer.getContents()[0].doc, img = doc.querySelector('img'); return [img.naturalWidth, img.src.slice(0, 5), doc.querySelector('table').getBoundingClientRect().width > 50] })
    assert.deepEqual(shown, [10, 'blob:', true])
    await page.evaluate(() => [...document.querySelector('foliate-view').renderer.getContents()[0].doc.querySelectorAll('a')].find(a => a.textContent === '回到緒論').click()); await wait(700)
    assert.equal(await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents()[0].index), 1)
})
await check('a novel without heading styles still gets its chapters', async () => { await open('小說'); assert.deepEqual(await toc(), [[0, '第一章 出發'], [0, '第二章 出發'], [0, '第三章 出發']]) })
await check('a document set downwards is read from the right, and can be laid across', async () => {
    await open('直式'); const mode = () => page.evaluate(() => { const { doc } = document.querySelector('foliate-view').renderer.getContents()[0]; return [doc.defaultView.getComputedStyle(doc.body).writingMode, readextra.reader.viewer.rtl] })
    assert.deepEqual(await mode(), ['vertical-rl', true])
    await page.evaluate(() => readextra.reader.openPanel('layout')); await page.click('.panel .choice:text-is("改成橫排")'); await wait(600); assert.deepEqual(await mode(), ['horizontal-tb', false])
})
await check('the old kind: text, headings, table and note', async () => {
    await open('舊版'); assert.deepEqual(await toc(), [[0, '緒論'], [0, '圖表'], [1, '小節']])
    const all = (await chapter(0)).all + (await chapter(1)).all + (await chapter(2)).all
    for (const part of ['測試文件', '第一段有粗體、大字和', '一、研究背景', '(一) 現況', '(二) 問題', '二、研究方法', '(一) 資料', '● 點', '甲乙', '丁', '戊', '結尾。', '註腳的內容']) assert.ok(all.includes(part), `${part} in ${all}`)
    assert.doesNotMatch(all, /HYPERLINK|\x13|\x07/); assert.match((await chapter(2)).html, /<table/)
})
await check('a thesis: who wrote it stays with the abstract, contents lead on, no empty pages', async () => {
    const page1 = '<w:r><w:br w:type="page"/></w:r>', tab = '<w:r><w:tab/></w:r>', field = code => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`, end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    const math = '<m:oMath><m:r><m:t>y=x</m:t></m:r></m:oMath>', list = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
    makeWord(path.join(root, '學位論文.docx'), [
        p('封面'), p('', '<w:sectPr/>'), p('題目一'), p('研究生：某某'), p('摘要', '<w:pStyle w:val="1"/>'), p('摘要的內容。'), p('', '').replace('<w:r><w:t xml:space="preserve"></w:t></w:r>', page1),
        p('目錄', '<w:pStyle w:val="1"/>'), p(r('第一章') + tab + field('PAGEREF _Toc7 \\h') + r('iii') + end, '<w:pStyle w:val="C"/>'),
        p('<w:bookmarkStart w:id="7" w:name="_Toc7"/>' + r('第一章'), '<w:pStyle w:val="1"/>'), p(r('第一項'), `<w:pStyle w:val="L"/>${list}<w:ind w:leftChars="0" w:firstLineChars="0"/>`), p(tab + math + tab + r('(1)')), p('', '').replace('<w:r><w:t xml:space="preserve"></w:t></w:r>', page1),
    ])
    await page.evaluate(() => { readextra.reader.close(); return readextra.library.refresh() }); await page.waitForFunction(() => readextra.store.books.some(b => b.t === "學位論文"), null, { timeout: 9000 }); await wait(800); await open('學位論文')
    assert.deepEqual(await toc(), [[0, '摘要'], [0, '目錄'], [0, '第一章']])
    assert.deepEqual([(await chapter(0)).all, (await chapter(1)).all, (await chapter(2)).all], ['封面', '題目一 研究生：某某 摘要 摘要的內容。', '目錄 第一章'])
    const last = await chapter(3); assert.match(last.html, /text-indent:-2\.00em"><span class="no"[^>]*>一、<\/span>第一項/); assert.match(last.html, /class="eq"><span><\/span><span><math displaystyle="true">.*<\/math><\/span><span>\(1\)<\/span>/); assert.doesNotMatch(last.html, /<p[^>]*><br><\/p>/)
    await page.evaluate(() => readextra.reader.viewer.goTo('2')); await wait(500)
    await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents()[0].doc.querySelector('.contents a').click()); await wait(700)
    assert.equal(await page.evaluate(() => document.querySelector('foliate-view').renderer.getContents()[0].index), 3)
})
await check('one file is opened without joining the library', async () => {
    const other = mkdtempSync(path.join(tmpdir(), 'rx-one-')), file = path.join(other, '單獨一份.docx'); makeWord(file, [p('只有這一份。')])
    await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ filePaths: [file] }) }, file)
    const before = await page.evaluate(() => { readextra.reader.close(); readextra.library.go({ view: 'folders' }); return readextra.store.books.length })
    await page.click('button:has-text("打開檔案")'); await page.waitForFunction(() => readextra.reader.viewer?.location && readextra.reader.book.t === '單獨一份', null, { timeout: 9000 })
    assert.match((await chapter(0)).all, /只有這一份/); assert.equal(await page.evaluate(() => readextra.store.books.length), before)
})
await check('the parts of a file are found wherever it says they are', async () => {
    const { zip } = await import('./make-epub.mjs')
    const rel = (type, target) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`
    const body = text => `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`
    writeFileSync(path.join(root, '絕對.docx'), zip([['_rels/.rels', rel('officeDocument', '/word/document2.xml')], ['word/document2.xml', body('絕對的位置')]]))
    writeFileSync(path.join(root, '寫錯.docx'), zip([['_rels/.rels', rel('officeDocument', 'nowhere/a.xml')], ['word/document.xml', body('寫錯的位置')]]))
    await page.evaluate(() => { readextra.reader.close(); return readextra.library.refresh() }); await page.waitForFunction(() => readextra.store.books.some(b => b.t === '寫錯'))
    await open('絕對'); assert.match((await chapter(0)).all, /絕對的位置/); await open('寫錯'); assert.match((await chapter(0)).all, /寫錯的位置/)
})
await check('copying reaches the clipboard, also from the diary', async () => {
    await page.evaluate(() => readextra.reader.close()); await page.click('button:has-text("設定")'); await wait(300); await page.click('button:has-text("進階")'); await wait(300); await page.click('button:has-text("問題紀錄")'); await wait(300)
    await page.locator('button', { hasText: '複製' }).click(); await wait(300); assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /--- ReadExtra/); assert.match(await page.textContent('.toast'), /複製/)
    await page.keyboard.press('Escape'); await wait(300)
})
await check('a password is named as the reason', async () => { await open('有密碼'); assert.match(await page.textContent('.reader .message'), /有密碼.*Word/) })
assert.deepEqual(log.filter(line => /PAGEERROR/.test(line)), [])
console.log(`${passed} passed`)
await app.close()
