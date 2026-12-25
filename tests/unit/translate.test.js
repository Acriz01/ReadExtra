import test from 'node:test'
import assert from 'node:assert/strict'
import { detectLanguage, needsNoTranslation, prepare, tidy } from '../../app/src/translate/languages.js'
import { findRoute, readCatalogue } from '../../app/src/translate/catalogue.js'

test('languages are recognised from a paragraph', () => {
    const cases = {
        en: 'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.',
        de: 'Als Gregor Samsa eines Morgens aus unruhigen Träumen erwachte, fand er sich in seinem Bett zu einem ungeheueren Ungeziefer verwandelt.',
        fr: 'Longtemps, je me suis couché de bonne heure. Parfois, à peine ma bougie éteinte, mes yeux se fermaient si vite que je n’avais pas le temps.',
        es: 'En un lugar de la Mancha, de cuyo nombre no quiero acordarme, no ha mucho tiempo que vivía un hidalgo de los de lanza en astillero.',
        ja: '吾輩は猫である。名前はまだ無い。', ko: '죽는 날까지 하늘을 우러러 한 점 부끄럼이 없기를', ru: 'Все счастливые семьи похожи друг на друга.',
        'zh-Hant': '這是一個關於時間與記憶的故事。', 'zh-Hans': '这是一个关于时间与记忆的故事。',
    }
    for (const [code, text] of Object.entries(cases)) assert.equal(detectLanguage(text), code)
    assert.equal(detectLanguage('Alice was beginning to get very tired of sitting by her sister on the bank.', 'zh-TW'), 'en', 'the text wins over a wrong label')
    assert.equal(detectLanguage('12 — 34'), '')
})
test('text that is already in the wanted language is left alone', () => {
    assert.equal(needsNoTranslation('這一段本來就是中文。', 'en', 'zh-Hant'), true)
    assert.equal(needsNoTranslation('* * *', 'en', 'zh-Hant'), true)
    assert.equal(needsNoTranslation('https://example.com/a', 'en', 'zh-Hant'), true)
    assert.equal(needsNoTranslation('Chapter One', 'en', 'zh-Hant'), false)
    assert.equal(needsNoTranslation('Chapter One', 'zh-Hant', 'en'), true)
    assert.equal(needsNoTranslation('Chapitre premier', 'fr', 'en'), false)
})
test('punctuation of Chinese translations', () => {
    assert.equal(tidy('愛麗絲心想:「沒有圖片,有什麼用?」', 'zh-Hant'), '愛麗絲心想：「沒有圖片，有什麼用？」')
    assert.equal(tidy('營收為42億美元,較去年成長1,200萬(約12%)。', 'zh-Hant'), '營收為42億美元，較去年成長1,200萬（約12%）。')
    assert.equal(tidy('我從來沒說過,」福爾摩斯回答。', 'zh-Hant', '"I never said that," Holmes replied.'), '「我從來沒說過，」福爾摩斯回答。')
    assert.equal(tidy('兔子說:「我會遲到的!', 'zh-Hant', 'The Rabbit said, “I shall be late!”'), '兔子說：「我會遲到的！」')
    assert.equal(tidy('我對自己說:「我快睡著了。」»', 'zh-Hant', 'me dire : « Je m’endors. »'), '我對自己說：「我快睡著了。」')
    assert.equal(tidy('「他說', 'zh-Hant', '“He said'), '「他說')
    assert.equal(tidy('第七章(瘋狂茶會)', 'zh-Hant'), '第七章（瘋狂茶會）')
    assert.equal(tidy('It is 3:15, he said.', 'en'), 'It is 3:15, he said.')
})
const record = (from, to, type, more = {}) => ({
    sourceLanguage: from, targetLanguage: to, fileType: type, version: '3.0', architecture: 'base-memory', filter_expression: '',
    attachment: { location: `x/${from}${to}-${type}-${more.version ?? ''}.zst`, size: 10, hash: 'h', mimetype: 'application/zstd' }, ...more,
})
test('the list of packs: newest finished version, light enough for a phone, and to be had by everybody', () => {
    const record = (from, to, version, fileType, size, extra = {}) => ({ sourceLanguage: from, targetLanguage: to, version, fileType, architecture: 'base-memory', decompressedHash: `${from}${to}${version}${fileType}`, attachment: { size, location: 'x', mimetype: 'application/zstd' }, ...extra })
    const both = (from, to, version, extra) => [record(from, to, version, 'model', 20, extra), record(from, to, version, 'vocab', 10, extra)]
    const desktop = { filter_expression: "env.appinfo.OS != 'Android'", architecture: 'base' }
    const place = (from, to, version) => ({ files: { model: { path: `${from}-${to}-${version}/model.gz`, uncompressedHash: `${from}${to}${version}model` }, vocab: { path: `${from}-${to}-${version}/vocab.gz` } } })
    const packs = readCatalogue([
        ...both('en', 'zh-Hant', '2.0'), ...both('en', 'zh-Hant', '3.0'), ...both('en', 'zh-Hant', '4.0a1'), ...both('fr', 'en', '3.1'),
        ...both('ja', 'en', '3.0', desktop), ...both('ja', 'en', '3.1'), ...both('gl', 'en', '3.0'), record('sv', 'en', '3.0', 'model', 5),
    ], { models: { a: [place('en', 'zh-Hant', '2.0'), place('en', 'zh-Hant', '3.0')], b: [place('fr', 'en', '3.1'), place('ja', 'en', '3.0'), place('ja', 'en', '3.1')] } })
    assert.deepEqual(packs.map(p => `${p.from}>${p.to} ${p.version}`), ['en>zh-Hant 3.0', 'fr>en 3.1', 'ja>en 3.1'])
    assert.equal(packs[0].size, 30)
    assert.deepEqual(packs[0].files.map(f => f.path), ['en-zh-Hant-3.0/model.gz', 'en-zh-Hant-3.0/vocab.gz'])
    assert.deepEqual(findRoute(packs, 'en', 'zh-Hant').length, 1)
    assert.deepEqual(findRoute(packs, 'fr', 'zh-Hant').map(p => p.from), ['fr', 'en'])
    assert.equal(findRoute(packs, 'fr', 'de'), null)
})
test('both ways of writing Chinese share the packs that come with the app', () => {
    const packs = [{ from: 'en', to: 'zh-Hant' }, { from: 'zh-Hans', to: 'en' }]
    for (const code of ['zh-Hant', 'zh-Hans']) {
        assert.deepEqual(findRoute(packs, 'en', code), [packs[0]])
        assert.deepEqual(findRoute(packs, code, 'en'), [packs[1]])
    }
    const own = { from: 'en', to: 'zh-Hans' }
    assert.deepEqual(findRoute([own, ...packs], 'en', 'zh-Hans'), [own])
    assert.equal(findRoute(packs, 'zh-Hant', 'ja'), null)
})
test('Japanese dialogues: the speaker is translated apart from the words', () => {
    const { parts, join } = prepare('店長　先生はいいます。そうだ！　行こう。', 'ja')
    assert.deepEqual(parts, ['店長：', '先生は言います。そうだ！', '行こう。'])
    assert.equal(join(['店長:', '老師說。對！', '走吧。']), '店長：老師說。對！ 走吧。')
    assert.deepEqual(prepare('Der Hund\u00ade　bellt.', 'de').parts, ['Der Hunde　bellt.'])
})
