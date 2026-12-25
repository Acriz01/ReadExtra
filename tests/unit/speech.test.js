import test from 'node:test'
import assert from 'node:assert/strict'
import { joinSentences, WebSpeechEngine } from '../../app/src/speech/web-engine.js'

// a voice that takes its time to start and 10 ms for each letter
const pretend = ({ boundaries = true } = {}) => {
    const spoken = []
    let queue = [], busy = false, stop = null
    const run = async () => {
        if (busy) return
        busy = true
        while (queue.length) {
            const u = queue.shift()
            let cancelled = false
            stop = () => { cancelled = true }
            await new Promise(r => setTimeout(r, 5))
            if (cancelled) { u.onerror({ error: 'interrupted' }); continue }
            spoken.push(u.text)
            u.onstart?.()
            for (let i = 0; i < u.text.length && !cancelled; i++) { if (boundaries) u.onboundary?.({ charIndex: i }); await new Promise(r => setTimeout(r, 1)) }
            cancelled ? u.onerror({ error: 'interrupted' }) : u.onend()
        }
        busy = false
    }
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.rate = 1 } }
    globalThis.speechSynthesis = {
        getVoices: () => [{ voiceURI: 'a', name: 'Plain', lang: 'zh-TW' }, { voiceURI: 'b', name: 'Better (Natural)', lang: 'zh-TW' }],
        speak: u => { queue.push(u); run() }, cancel: () => { const rest = queue; queue = []; stop?.(); for (const u of rest) u.onerror({ error: 'canceled' }) }, addEventListener() {},
    }
    return spoken
}
const items = (s, ...texts) => texts.map((t, i) => ({ s, i, t }))
const play = (list, options = {}) => new Promise((resolve, reject) => {
    const engine = new WebSpeechEngine(), places = []
    engine.most = options.most ?? 30
    engine.addEventListener('position', ({ detail }) => { places.push(`${detail.s}.${detail.i}`); options.onPlace?.(engine, places) })
    engine.addEventListener('end', () => resolve(places))
    engine.addEventListener('error', ({ detail }) => reject(new Error(detail.message)))
    engine.start({ items: list, at: options.at ?? { s: list[0].s, i: 0 }, rate: 1, voice: '' })
    engine.finish()
})

test('sentences are joined without changing what is said', () => {
    assert.deepEqual(joinSentences(['第一章', '他來了。', '她走了！']), { text: '第一章。他來了。她走了！', starts: [0, 4, 8] })
    assert.deepEqual(joinSentences(['Chapter One', 'He came.', 'She left.']), { text: 'Chapter One. He came. She left.', starts: [0, 13, 22] })
})
test('several sentences are said in one go, and the place is still followed one by one', async () => {
    const spoken = pretend()
    const places = await play([...items(0, '一二三四五六七八九。', '甲乙丙丁戊己庚辛。', '子丑寅卯辰巳午未。', '東南西北。'), ...items(1, '下一章的第一句。', '第二句。')])
    assert.deepEqual(places, ['0.0', '0.1', '0.2', '0.3', '1.0', '1.1'])
    // 30 letters at most, and never across a chapter
    assert.deepEqual(spoken, ['一二三四五六七八九。甲乙丙丁戊己庚辛。子丑寅卯辰巳午未。', '東南西北。', '下一章的第一句。第二句。'])
})
test('skipping goes on from the sentence that is being said, not from the start of the block', async () => {
    const spoken = pretend()
    let skipped = false
    const places = await play(items(0, '一二三四五六七八。', '甲乙丙丁戊己庚。', '子丑寅卯辰巳。', '東南西北。'), { onPlace: (engine, list) => { if (!skipped && list.at(-1) === '0.1') { skipped = true; setTimeout(() => engine.skip(1)) } } })
    assert.deepEqual(places, ['0.0', '0.1', '0.2', '0.3'])
    assert.ok(spoken.at(-1).startsWith('子丑寅卯辰巳。'))
})
test('better voices of the system are offered first', async () => {
    pretend()
    assert.deepEqual((await new WebSpeechEngine().voices()).map(v => v.id), ['b', 'a'])
})
