import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { detectEncoding, decodeText } from '../../app/src/text/encoding.js'
import { splitChapters } from '../../app/src/book/txt.js'

const encode = (text, enc) => {
    const out = execFileSync('python3', ['-c', `import sys;sys.stdout.buffer.write(sys.stdin.buffer.read().decode('utf-8').encode('${enc}','ignore'))`], { input: text })
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.length)
}
const trad = '第一章 夜行\n　　列車駛過漆黑的隧道，窗外什麼都沒有。她把外套拉緊，輕聲說：「我們到了嗎？」\n　　沒有人回答。遠處傳來鐘聲，一共響了七下。\n'.repeat(5)
const simp = '第一章 夜行\n　　列车驶过漆黑的隧道，窗外什么都没有。她把外套拉紧，轻声说：“我们到了吗？”\n　　没有人回答。远处传来钟声，一共响了七下。\n'.repeat(5)

for (const [name, text, enc, want] of [
    ['Big5', trad, 'cp950', 'big5'], ['GBK', simp, 'gbk', 'gb18030'],
    ['GBK with Traditional text', trad, 'gbk', 'gb18030'],
    ['UTF-8', trad, 'utf-8', 'utf-8'], ['UTF-16 with mark', trad, 'utf-16', 'utf-16le'],
    ['Shift JIS', 'これは日本語のテキストです。あいうえおかきくけこ。\n'.repeat(10), 'shift_jis', 'shift_jis'],
    ['short Big5', '你好，這是一個測試檔案。', 'cp950', 'big5'], ['short GBK', '你好，这是一个测试文件。', 'gbk', 'gb18030'],
    ['English', 'It was a dark night. Nobody spoke.', 'ascii', 'utf-8'],
    ['Latin-1', 'Il était une fois un café très agréable. '.repeat(20), 'latin-1', 'windows-1252'],
]) test(`encoding: ${name}`, () => {
    const bytes = encode(text, enc)
    assert.equal(detectEncoding(bytes), want)
    if (enc !== 'gbk' || text === simp) assert.equal(decodeText(bytes), text)
})
test('UTF-8 body after a long ASCII start', () => {
    assert.equal(detectEncoding(encode('a'.repeat(70000) + trad.repeat(400), 'utf-8')), 'utf-8')
})
test('chapters', () => {
    const body = '他走了很久，終於看見了燈火。\n'.repeat(30)
    const text = `楔子\n${body}第一章 夜行\n${body}第二章：到站\n${body}第三章的開頭他就知道了。\n第十二回 重逢\n${body}`
    const { chapters } = splitChapters(text)
    assert.deepEqual(chapters.map(c => c.title), ['楔子', '第一章 夜行', '第二章：到站', '第十二回 重逢'])
})
test('text without chapters is cut into pieces', () => {
    const { chapters, hasHeadings } = splitChapters('一段沒有章節的文字，只是一直寫下去。\n'.repeat(2000))
    assert.equal(hasHeadings, false)
    assert.ok(chapters.length > 3)
})
test('hard-wrapped lines are joined', () => {
    const para = 'It was the best of times, it was the worst of times, it was the\nage of wisdom, it was the age of foolishness, it was the epoch of\nbelief, it was the season of Light.\n\n'
    const { chapters } = splitChapters(para.repeat(30))
    assert.equal(chapters[0].paragraphs.length, 30)
    assert.match(chapters[0].paragraphs[0], /was the age of wisdom/)
})
import { chineseScript } from '../../app/src/text/normalize.js'
test('script detection', () => {
    assert.equal(chineseScript(trad), 'zh-Hant')
    assert.equal(chineseScript(simp), 'zh-Hans')
    assert.equal(chineseScript('It was a dark night.'), null)
    assert.equal(chineseScript('これは日本語のテキストです。今日は電車に乗りました。'), null)
})
import { fold, plain } from '../../app/src/text/normalize.js'
test('look-alike characters from PDFs', () => {
    assert.equal(plain('⾞票⼀張'), '車票一張')
    assert.equal(fold('⾞票'), fold('车票'))
})
test('headings in a frame, repeated headings, leftovers of a web page', () => {
    const body = '他走了很久，終於看見了燈火。\n'.repeat(30)
    const { chapters } = splitChapters(`《書》来自: http://example.com\n\n===第1章 燈塔===\n\n${body}===第2章 下雨===\n第2章  下雨&lt;/p&gt;\n&lt;/p&gt;\n${body}【第三章】燈\n${body}===第4章 是誰？===\n${body}☆ 番外 ☆\n${body}`)
    assert.deepEqual(chapters.map(c => c.title), ['第1章 燈塔', '第2章 下雨', '第三章 燈', '第4章 是誰？', '番外'])
    assert.ok(chapters.every(c => c.paragraphs.every(p => !/[<>&]/.test(p))))
    assert.equal(chapters[1].paragraphs.length, 30)
})
test('ordinary text with < and & is left alone', () => {
    const { chapters } = splitChapters('若 a < b 且 b > c，則 R&D 成立。\n')
    assert.equal(chapters[0].paragraphs[0], '若 a < b 且 b > c，則 R&D 成立。')
})
