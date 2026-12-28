// The numbers of automatic lists. Word only stores that a paragraph is an item of
// a list, so 一、（一） and 甲、 have to be counted here.
const HAN = '〇一二三四五六七八九', LEGAL = { trad: ['零壹貳參肆伍陸柒捌玖', '拾佰仟'], simp: ['零壹贰叁肆伍陆柒捌玖', '拾佰仟'] }

/** 12 → 十二, 105 → 一百零五 */
const han = (n, digits = '零一二三四五六七八九', units = '十百千', legal) => {
    if (n < 1 || n > 9999) return String(n)
    let out = '', gap = false
    for (let place = 3; place >= 0; place--) {
        const d = Math.floor(n / 10 ** place) % 10
        if (!d) { gap = !!out; continue }
        if (gap) { out += digits[0]; gap = false }
        out += (place === 1 && d === 1 && !out && !legal ? '' : digits[d]) + (place ? units[place - 1] : '')
    }
    return out
}
const roman = n => {
    if (n < 1 || n > 3999) return String(n)
    let out = ''
    for (const [value, sign] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= value) { out += sign; n -= value }
    return out
}
// after z comes aa, then bb
const letter = n => n < 1 || n > 9999 ? String(n) : String.fromCharCode(97 + (n - 1) % 26).repeat(Math.ceil(n / 26))
const row = signs => n => n > 0 ? signs[(n - 1) % signs.length] : String(n)
const digits = (n, set) => String(n).replace(/\d/g, d => set[d])
const circle = n => n < 1 ? String(n) : n <= 20 ? String.fromCharCode(0x245f + n) : n <= 35 ? String.fromCharCode(0x3250 + n - 20) : n <= 50 ? String.fromCharCode(0x32b0 + n - 35) : `(${n})`

const FORMATS = {
    decimal: String, decimalZero: n => String(n).padStart(2, '0'),
    upperRoman: roman, lowerRoman: n => roman(n).toLowerCase(), upperLetter: n => letter(n).toUpperCase(), lowerLetter: letter,
    taiwaneseCounting: n => han(n), taiwaneseCountingThousand: n => han(n), chineseCounting: n => han(n), chineseCountingThousand: n => han(n), japaneseCounting: n => han(n), ideographZodiacTraditional: n => n < 1 ? String(n) : row('甲乙丙丁戊己庚辛壬癸')(n) + row('子丑寅卯辰巳午未申酉戌亥')(n),
    ideographLegalTraditional: n => han(n, ...LEGAL.trad, true), chineseLegalSimplified: n => han(n, ...LEGAL.simp, true), japaneseLegal: n => han(n, '零壱弐参四伍六七八九', '拾百阡', true),
    ideographTraditional: row('甲乙丙丁戊己庚辛壬癸'), ideographZodiac: row('子丑寅卯辰巳午未申酉戌亥'),
    ideographDigital: n => digits(n, HAN), taiwaneseDigital: n => digits(n, HAN), japaneseDigitalTenThousand: n => digits(n, HAN), koreanDigital2: n => digits(n, HAN),
    decimalFullWidth: n => digits(n, '０１２３４５６７８９'), decimalFullWidth2: n => digits(n, '０１２３４５６７８９'), decimalHalfWidth: String,
    decimalEnclosedCircle: circle, decimalEnclosedCircleChinese: circle, decimalEnclosedParen: n => n <= 20 ? String.fromCharCode(0x2473 + n) : `(${n})`, decimalEnclosedFullstop: n => n <= 20 ? String.fromCharCode(0x2487 + n) : `${n}.`,
    ideographEnclosedCircle: n => n <= 10 ? String.fromCharCode(0x327f + n) : han(n),
    aiueo: row('アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン'), aiueoFullWidth: row('アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン'), iroha: row('イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス'), irohaFullWidth: row('イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス'),
    ganada: row('가나다라마바사아자차카타파하'), chosung: row('ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'), koreanDigital: n => digits(n, '영일이삼사오육칠팔구'), koreanCounting: n => han(n, '영일이삼사오육칠팔구', '십백천'),
    ordinal: n => n + (/1\d$/.test(n) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'), numberInDash: n => `- ${n} -`, none: () => '',
}
export const formatNumber = (n, format) => (FORMATS[format] ?? String)(n)

/** Letters of the symbol typefaces that come with Word, as signs every typeface has. */
const WINGDINGS = { 0x21: '✏', 0x22: '✂', 0x28: '☎', 0x2a: '✉', 0x46: '☞', 0x4a: '☺', 0x4c: '☹', 0x6c: '●', 0x6d: '○', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x72: '❒', 0x74: '◆', 0x75: '◆', 0x76: '❖', 0x77: '◆', 0x9f: '•', 0xa1: '○', 0xa7: '▪', 0xa8: '□', 0xab: '★', 0xb2: '✦', 0xd8: '➢', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑' }
const SYMBOL = { 0xb7: '•', 0xae: '→', 0xac: '←', 0xb1: '±', 0xb4: '×', 0xb8: '÷', 0xa3: '≤', 0xb3: '≥', 0xb9: '≠', 0xbb: '≈', 0xa5: '∞', 0xd6: '√', 0xe5: '∑', 0xf2: '∫', 0x61: 'α', 0x62: 'β', 0x67: 'γ', 0x64: 'δ', 0x44: 'Δ', 0x65: 'ε', 0x71: 'θ', 0x6c: 'λ', 0x6d: 'μ', 0x70: 'π', 0x73: 'σ', 0x53: 'Σ', 0x66: 'φ', 0x77: 'ω', 0x57: 'Ω', 0xb0: '°' }
export const symbol = (code, font = '') => {
    if (code >= 0xf000 && code <= 0xf0ff) code -= 0xf000
    if (/wingdings 2/i.test(font)) return { 0x50: '✓', 0x52: '☑', 0x4f: '✗', 0x51: '☒', 0xa3: '□', 0x97: '●', 0x98: '●' }[code] ?? '•'
    if (/wingdings/i.test(font)) return WINGDINGS[code] ?? '•'
    if (/symbol/i.test(font)) return SYMBOL[code] ?? (code > 0x20 && code < 0x7f ? String.fromCharCode(code) : '•')
    return code > 0x20 ? String.fromCharCode(code) : ''
}
/** The sign before an item of a list without numbers. */
export const bullet = (text, font) => [...text].map(c => { const code = c.codePointAt(0); return code >= 0xe000 && code <= 0xf8ff || /wingdings|symbol/i.test(font ?? '') ? symbol(code, font || 'Symbol') : c }).join('')

/** Counts through the lists of a document. */
export class Counter {
    #counts = new Map()
    #begun = new Set()
    /** `lists`: id → { shared, levels: [{ start, format, text, font, legal }], from: { level: number } } */
    constructor(lists) { this.lists = lists }
    next(id, level) {
        const list = this.lists.get(id), own = list?.levels[level]
        if (!own) return ''
        if (!this.#counts.has(list.shared)) this.#counts.set(list.shared, [])
        const counts = this.#counts.get(list.shared)
        if (!this.#begun.has(id)) {
            this.#begun.add(id)
            // A list override changes the starting value on every restart of that
            // level. A parent entry clears its children, but not their overrides.
            for (const at of Object.keys(list.from ?? {})) counts.length = Math.min(counts.length, +at)
        }
        counts[level] = (counts[level] ?? (list.from?.[level] ?? own.start) - 1) + 1
        counts.length = level + 1
        if (own.format === 'bullet') return bullet(own.text, own.font)
        return own.text.replace(/%(\d)/g, (_, d) => {
            const of = list.levels[d - 1]
            return of ? formatNumber(counts[d - 1] ??= list.from?.[d - 1] ?? of.start, own.legal && d - 1 < level ? 'decimal' : of.format) : ''
        })
    }
}
