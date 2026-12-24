import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/** Runs a sample plugin against answers made up here. */
const load = (name, settings, answer) => {
    const sent = []
    let item
    const readextra = {
        settings, translators: { register: x => { item = x } },
        fetch: async (url, options) => {
            const body = JSON.parse(options.body)
            sent.push({ url, headers: options.headers, body })
            const { status = 200, value } = answer(body, sent.length)
            return { status, ok: status < 300, json: () => value, text: () => JSON.stringify(value) }
        },
    }
    new Function('readextra', readFileSync(new URL(`../../plugins/${name}/main.js`, import.meta.url), 'utf8'))(readextra)
    return { translate: job => item.translate(job), sent }
}
const says = content => ({ value: { choices: [{ message: { content } }] } })

test('AI plugin: several paragraphs in one question, in the right order', async () => {
    const { translate, sent } = load('ai-translate', { url: 'http://x/v1/', key: '', model: 'm', note: '' }, () => says('<think>hm [[1]] no</think>[[1]]\n一\n\n[[2]]\n二\n第二行'))
    assert.deepEqual(await translate({ texts: ['one', 'two'], from: 'en', to: 'zh-Hant' }), ['一', '二\n第二行'])
    assert.equal(sent[0].url, 'http://x/v1/chat/completions')
    assert.match(sent[0].body.messages[0].content, /Traditional Chinese/)
    assert.equal(sent[0].headers.Authorization, undefined)
})
test('AI plugin: a model that loses the numbers is asked one by one', async () => {
    const { translate, sent } = load('ai-translate', { url: 'http://x/v1', key: 'k', model: 'm' }, (body, n) => says(n === 1 ? '一二' : body.messages[1].content.toUpperCase()))
    assert.deepEqual(await translate({ texts: ['one', 'two'], from: 'en', to: 'de' }), ['ONE', 'TWO'])
    assert.equal(sent.length, 3)
})
test('DeepL plugin: free and paid address, script of Chinese', async () => {
    for (const [key, host] of [['abc:fx', 'api-free.deepl.com'], ['abc', 'api.deepl.com']]) {
        const { translate, sent } = load('deepl-translate', { key }, body => ({ value: { translations: body.text.map(text => ({ text: text + '!' })) } }))
        assert.deepEqual(await translate({ texts: ['a', 'b'], from: 'en', to: 'zh-Hant' }), ['a!', 'b!'])
        assert.equal(new URL(sent[0].url).host, host)
        assert.deepEqual([sent[0].body.source_lang, sent[0].body.target_lang, sent[0].headers.Authorization], ['EN', 'ZH-HANT', 'DeepL-Auth-Key ' + key])
    }
    await assert.rejects(load('deepl-translate', { key: 'x' }, () => ({ status: 456, value: {} })).translate({ texts: ['a'], from: 'en', to: 'ja' }), /額度/)
})
test('LibreTranslate plugin', async () => {
    const { translate, sent } = load('libretranslate', { url: 'http://nas:5000/', key: '' }, body => ({ value: { translatedText: body.q.map(text => text.toUpperCase()) } }))
    assert.deepEqual(await translate({ texts: ['a', 'b'], from: 'en', to: 'zh-Hans' }), ['A', 'B'])
    assert.deepEqual(sent[0].body, { q: ['a', 'b'], source: 'en', target: 'zh-Hans', format: 'text' })
})
