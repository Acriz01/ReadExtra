// Book covers. A book without one gets a cloth-bound cover with a paper title
// slip, the way thread-bound books are labelled.
import { printCover } from './cover-print.js'
import { h } from './dom.js'
import { platform } from '../platform/index.js'

const CLOTH = ['indigo', 'pine', 'madder', 'ochre', 'slate']
const pick = text => {
    let n = 7
    for (const ch of text) n = (n * 31 + ch.codePointAt(0)) >>> 0
    return CLOTH[n % CLOTH.length]
}
export const cover = (book, small) => {
    if (book.c) return h('div.cover', {}, h('img', {
        src: platform.coverURL(book.id, book.c), alt: '', loading: 'lazy', decoding: 'async', draggable: false,
        onLoad: e => printCover(e.currentTarget),
        onError: e => e.target.parentElement?.replaceWith(cloth(book, small)),
    }))
    return cloth(book, small)
}
const cloth = (book, small) => {
    const title = book.t.trim() || '—'
    // vertical slips suit Chinese titles; Latin ones are written across
    const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(title)
    const letters = [...title.replace(/[（(【[].*$/, '').trim() || title]
    const shown = cjk ? letters.slice(0, small ? 4 : 14).join('') + (letters.length > (small ? 4 : 14) && !small ? '…' : '') : small ? letters.slice(0, 2).join('') : title
    return h(`div.cover.cloth.${pick(title)}.${cjk ? 'down' : 'across'}`, { 'aria-hidden': 'true' },
        h('div.slip', {}, h('span', {}, shown)), !small && h('small', {}, book.f))
}
