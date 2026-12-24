// Text normalisation shared by the library search and the in-book search.
// Everything is folded to Simplified Chinese, lower case and half width, so
// 「銀河」 finds 「银河」 and the other way round.
import TS from 'opencc-js/dict/TSCharacters'

const map = new Map()
for (const pair of TS.split('|')) {
    const [from, to] = pair.split(' ')
    // keep the fold one-to-one: the in-book search relies on equal lengths
    if (from.length === 1 && to?.length === 1) map.set(from, to)
}
const pairs = [...map]
// Variants that OpenCC leaves alone but readers type interchangeably
for (const [from, to] of [
    ['着', '著'], ['妳', '你'], ['她', '他'], ['牠', '他'], ['它', '他'],
    ['裏', '里'], ['裡', '里'], ['台', '台'], ['臺', '台'], ['檯', '台'], ['颱', '台'],
    ['峯', '峰'], ['羣', '群'], ['綫', '线'], ['祕', '秘'], ['恒', '恆'], ['喫', '吃'],
]) map.set(from, to)

// characters that exist in one script only, to tell which one a text uses
const onlyTrad = new Set(pairs.map(([trad]) => trad)), onlySimp = new Set(pairs.map(([, simp]) => simp))
for (const ch of onlyTrad) onlySimp.delete(ch)

/** 'zh-Hant', 'zh-Hans', or null when the text is not Chinese. */
export const chineseScript = text => {
    let han = 0, kana = 0, trad = 0, simp = 0
    for (const ch of text) {
        if (ch >= '\u3041' && ch <= '\u30ff') kana++
        else if (ch >= '\u4e00' && ch <= '\u9fff') {
            han++
            if (onlyTrad.has(ch)) trad++
            else if (onlySimp.has(ch)) simp++
        }
    }
    if (han < 4 || kana > han / 8 || han < text.length / 12) return null
    return simp > trad ? 'zh-Hans' : 'zh-Hant'
}

/** Many PDFs use look-alikes (⾞ for 車) that searching and copying should not notice. */
const lookAlike = /[\u2e80-\u2fdf\uf900-\ufaff]/g
export const plain = str => str.replace(lookAlike, ch => {
    const usual = ch.normalize('NFKC')
    return usual.length === 1 ? usual : ch
})

const foldChar = ch => {
    const code = ch.charCodeAt(0)
    if (code < 0x80) return ch.toLowerCase()
    if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0).toLowerCase()
    if (code === 0x3000) return ' '
    const mapped = map.get(ch)
    if (mapped) return mapped
    const lower = ch.toLowerCase()
    return lower.length === 1 ? lower : ch
}

/** Fold a string without changing its length (UTF-16 units stay aligned). */
export const fold = str => {
    str = plain(str)
    let out = ''
    for (let i = 0; i < str.length; i++) out += foldChar(str[i])
    return out
}

const IGNORED = /[\s\p{P}\p{S}]+/gu

/** Fold and drop spaces, punctuation and symbols: the form used to match titles. */
export const squash = str => fold(str ?? '').replace(IGNORED, '')

/** Split a query into the parts that must all be found. */
export const queryTerms = query => fold(query ?? '').split(IGNORED).filter(Boolean)
