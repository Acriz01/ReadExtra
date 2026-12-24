// Which language is this text in, and what is that language called here?

// Languages the translation packs exist for; the list from the server replaces it once it is known.
export const LANGUAGES = ['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'ru', 'uk', 'pl', 'cs', 'sv', 'da', 'nb', 'fi',
    'tr', 'el', 'hu', 'ro', 'bg', 'hr', 'sk', 'sl', 'sr', 'lt', 'lv', 'et', 'is', 'ca', 'ar', 'fa', 'he', 'hi', 'bn', 'ta', 'te', 'kn', 'ml', 'gu', 'id', 'ms', 'vi', 'th']

const names = {}
export const languageName = (code, ui) => {
    // the shortest unmistakable names for the two ways of writing Chinese
    const own = { 'zh-Hant': { 'zh-Hant': '繁體中文', 'zh-Hans': '简体中文' }, 'zh-Hans': { 'zh-Hant': '繁體中文', 'zh-Hans': '简体中文' } }[ui]?.[code]
    if (own) return own
    try { return (names[ui] ??= new Intl.DisplayNames([ui, 'en'], { type: 'language' })).of(code) } catch { return code }
}

const WORDS = {
    en: 'the and of to in that was his with for had you not but her she from they this have were which',
    de: 'er in an sich seinem seine der die und das nicht ist ich sie ein zu mit den war von auf es sich dem eine auch wie im',
    fr: 'je me mes mon ma de du si ne ses sa le la les des et une dans que est pour qui pas il elle sur au plus avec vous par ce son',
    es: 'de lo un me mi tiempo si sin muy el los las una que en y no se por con para su como más pero lo del ella estaba al le',
    pt: 'de um me os uma que não com para do da em se mais por como mas ele ela ao foi seu sua dos',
    it: 'mi si la un se suo sua il gli una che di non per con del della sono si più come era ma anche nel lo le è',
    nl: 'de het een van en ik dat niet zijn op te is met voor hij maar ze aan er had ook',
    sv: 'och att det som en på är av för med den till inte han var jag sig hon ett om',
    da: 'og at det en den til er som på de med han af for ikke der var jeg sig hun et',
    nb: 'og det en til er som på de med han av for ikke jeg var seg hun et den fra også',
    fi: 'ja on ei että se hän oli mutta kun niin myös kuin sen joka minä mitä ole nyt',
    pl: 'i w nie na się z do to że jest jak o co ale po był tak za od jego',
    cs: 'a se na je že to v s z do jsem ale jak by si po tak byl za jeho co',
    tr: 'bir ve bu da de için o çok ne gibi ama daha ile var kadar olarak ben sonra değil',
    hu: 'a az és hogy nem egy is volt meg csak de mint ez azt már ha el még',
    ro: 'și în nu să o de la cu pe că un mai din care se a fost pentru ce este',
    id: 'yang dan di itu dengan untuk tidak dari dalam akan pada ini ke dia aku ada',
    vi: 'và của là không một có người những được trong cho đã này với các tôi anh',
}
const words = Object.entries(WORDS).map(([code, list]) => [code, new Set(list.split(' ').filter(word => word.length > 1))])

const count = (text, pattern) => text.match(pattern)?.length ?? 0
const SIMPLIFIED = /[们这对时会来说国个为过发经现还问没话开东车长门书见觉样让认识边进远应实]/g
const TRADITIONAL = /[們這對時會來說國個為過發經現還問沒話開東車長門書見覺樣讓認識邊進遠應實]/g

/** The language code, or '' when there is too little to go by. `hint` is what the book says about itself. */
export const detectLanguage = (text, hint = '') => {
    text = text.slice(0, 20000)
    const letters = count(text, /\p{L}/gu)
    if (letters < 2) return ''
    const share = pattern => count(text, pattern) / letters
    if (share(/[\u3040-\u30ff]/g) > 0.08) return 'ja'
    if (share(/[\uac00-\ud7af\u1100-\u11ff]/g) > 0.2) return 'ko'
    if (share(/[\u3400-\u9fff\uf900-\ufaff]/g) > 0.3) {
        const hans = count(text, SIMPLIFIED), hant = count(text, TRADITIONAL)
        return hans === hant ? /hans|cn|sg/i.test(hint) ? 'zh-Hans' : 'zh-Hant' : hans > hant ? 'zh-Hans' : 'zh-Hant'
    }
    for (const [code, pattern] of [['el', /[\u0370-\u03ff]/g], ['he', /[\u0590-\u05ff]/g], ['th', /[\u0e00-\u0e7f]/g], ['bn', /[\u0980-\u09ff]/g],
        ['ta', /[\u0b80-\u0bff]/g], ['te', /[\u0c00-\u0c7f]/g], ['kn', /[\u0c80-\u0cff]/g], ['ml', /[\u0d00-\u0d7f]/g], ['gu', /[\u0a80-\u0aff]/g]])
        if (share(pattern) > 0.3) return code
    const base = hint.toLowerCase().split(/[-_]/)[0]
    if (share(/[\u0900-\u097f]/g) > 0.3) return base === 'mr' ? 'mr' : 'hi'
    if (share(/[\u0600-\u06ff]/g) > 0.3) return ['fa', 'ur'].includes(base) ? base : /[پچژگ]/.test(text) ? 'fa' : 'ar'
    if (share(/[\u0400-\u04ff]/g) > 0.3) return ['bg', 'sr', 'be', 'uk'].includes(base) ? base : /[іїєґ]/i.test(text) ? 'uk' : 'ru'
    const found = text.toLowerCase().match(/\p{L}{2,}/gu) ?? []
    const scores = words.map(([code, list]) => [code, found.filter(word => list.has(word)).length / found.length])
        // what the book claims only decides when the text leaves room for doubt
        .map(([code, score]) => [code, score + (code === base ? 0.03 : 0)]).sort((a, b) => b[1] - a[1])
    if (scores[0][1] > 0.08) return scores[0][0]
    return LANGUAGES.includes(base) && !/^zh|ja|ko/.test(base) ? base : found.length > 3 ? 'en' : ''
}

/** Text that is already in the wanted language, or that has nothing to translate. */
export const needsNoTranslation = (text, from, to) => {
    if (!/\p{L}{2}|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(text)) return true
    if (/^\s*(https?:\/\/|www\.)\S+\s*$/i.test(text)) return true
    const cjk = code => /^(zh|ja|ko)/.test(code)
    if (cjk(from) === cjk(to)) return false
    const letters = count(text, /\p{L}/gu), share = count(text, /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) / letters
    return cjk(to) ? share > 0.5 : share < 0.15
}

/**
 * Splits a paragraph where the engine would otherwise mix things up: Japanese
 * dialogues put the speaker in front, followed by a wide space, and leave a
 * wide space after ! and ?. Returns the pieces and how to join their answers.
 */
export const prepare = (text, from) => {
    text = text.replace(/\u00ad/g, '').trim()
    if (from !== 'ja') return { parts: [text], join: ([answer]) => answer }
    // 言います is often written without its character, which reads as "is good"
    text = text.replace(/(?<=[はがもと])いい(?=ます|まし|ませ|なが)/g, '言い')
    const speaker = text.match(/^([^\s　、。！？…「」『』]{1,8})[　]+(?=\S)/)
    const rest = text.slice(speaker?.[0].length ?? 0).split(/(?<=[！？!?])[　]+/).filter(Boolean)
    return {
        parts: speaker ? [speaker[1] + '：', ...rest] : rest,
        join: answers => speaker ? answers[0].replace(/[\s:：,，。.]*$/, '：') + answers.slice(1).join(' ') : answers.join(' '),
    }
}

/** Punctuation the way it is printed in Chinese and Japanese books. */
export const tidy = (text, to, source = '') => {
    text = text.trim()
    if (!/^(zh|ja)/.test(to)) return text
    const C = '[\\u3040-\\u30ff\\u3400-\\u9fff\\u3000-\\u303f\\uff00-\\uffef]'
    const wide = { ',': '，', ':': '：', ';': '；', '?': '？', '!': '！', '.': '。' }
    text = text.replace(new RegExp(`(?<=${C})([,:;?!])\\s*|([,:;?!])\\s*(?=${C})`, 'g'), (_, a, b) => wide[a ?? b])
        .replace(new RegExp(`(?<=${C})\\.(?=$|[」』”])`, 'g'), '。')
        .replace(new RegExp(`\\((?=${C})([^()]*)\\)|\\(([^()]*${C})\\)`, 'g'), (_, a, b) => `（${a ?? b}）`)
        .replace(new RegExp(`(${C}) +(?=${C})`, 'g'), '$1')
    text = text.replace(/«\s*「|「\s*«/g, '「').replace(/»\s*」|」\s*»/g, '」').replace(/«\s*/g, '“').replace(/\s*»/g, '”')
    if (to === 'zh-Hant') text = text.replace(/“/g, '「').replace(/”/g, '」')
    // the engine sometimes loses the quotation mark at the beginning or the end
    const [open, close] = to === 'zh-Hans' ? ['“', '”'] : ['「', '」']
    const first = text.indexOf(close), last = text.lastIndexOf(open)
    if (/^\s*["“「„«]/.test(source) && !/^[「『“‘]/.test(text) && (first < 0 || text.slice(0, first).indexOf(open) < 0)) text = open + text
    if (/["”」“»]\s*$/.test(source) && !/[」』”’]$/.test(text) && last >= 0 && text.indexOf(close, last) < 0) text += close
    return text
}
