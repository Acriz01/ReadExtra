// The guide inside the app: every function described, found by typing.
import { language, t } from '../i18n/index.js'
import { platform } from '../platform/index.js'
import { fold, queryTerms } from '../text/normalize.js'
import { h, iconButton, sheet } from './dom.js'
import { icon } from './icons.js'
import { TOPICS } from '../help/topics.js'
import hant from '../help/zh-Hant.json'
import hans from '../help/zh-Hans.json'
import en from '../help/en.json'
import ja from '../help/ja.json'
import ko from '../help/ko.json'
import de from '../help/de.json'
import fr from '../help/fr.json'
import es from '../help/es.json'

const TEXTS = { 'zh-Hant': hant, 'zh-Hans': hans, en, ja, ko, de, fr, es }
/** Places the guide can lead to; main.js fills them in. */
export const help = { places: {} }

// [key] stands for the name a button really has in this language
const named = text => text.replace(/\[([\w.]+)\]/g, (_, key) => t(key))

const entries = () => {
    const texts = TEXTS[language()] ?? en
    return TOPICS.flatMap(({ group, items }) => items.filter(({ on }) => !on || on === platform.kind).map(({ id, icon, go }) => {
        const { title, keys = '', body, desktop = [], android = [] } = texts[id] ?? en[id]
        const lines = [...body, ...platform.kind === 'android' ? android : desktop].map(named)
        const own = { group, id, icon, go, title: named(title), lines }
        // English words are always understood as well
        return { ...own, head: fold(own.title), all: fold([own.title, keys, en[id].keys ?? '', ...lines].join('\n')) }
    }))
}
/** Topics that hold every word of the query, those with it in the name first. */
export const findHelp = query => {
    const terms = queryTerms(query)
    const list = entries()
    if (!terms.length) return list
    const score = entry => terms.reduce((sum, term) => sum + (entry.head.includes(term) ? 10 : 1), 0)
    return list.filter(entry => terms.every(term => entry.all.includes(term))).sort((a, b) => score(b) - score(a))
}

const marked = (text, terms) => {
    if (!terms.length) return [text]
    const plain = fold(text), out = []
    let at = 0
    while (at < text.length) {
        let next = -1, length = 0
        for (const term of terms) { const i = plain.indexOf(term, at); if (i >= 0 && (next < 0 || i < next)) { next = i; length = term.length } }
        if (next < 0) break
        out.push(text.slice(at, next), h('mark', {}, text.slice(next, next + length)))
        at = next + length
    }
    return [...out, text.slice(at)]
}
const paragraphs = (lines, terms) => {
    const out = []
    for (const line of lines) {
        if (!line.startsWith('- ')) { out.push(h('p', {}, marked(line, terms))); continue }
        if (out.at(-1)?.localName !== 'ul') out.push(h('ul'))
        // "- name: what it does" gets its name in bold
        const [, name, rest] = /^- (?:([^：:]{1,40})[：:]\s*)?(.*)$/s.exec(line)
        out.at(-1).append(h('li', {}, name && h('strong', {}, marked(name, terms)), name && h('br'), marked(rest, terms)))
    }
    return out
}

export const openHelp = (query = '') => {
    const input = h('input', { type: 'search', enterKeyHint: 'search', autocomplete: 'off', spellcheck: false, placeholder: t('help.search'), 'aria-label': t('help.search'), value: query, onInput: () => draw() })
    const list = h('div.help-list')
    const card = (entry, terms, open) => h('details.help-card', { open }, h('summary', {}, icon(entry.icon), h('span', {}, marked(entry.title, terms)), icon('right', 'turn')),
        h('div.help-text', {}, paragraphs(entry.lines, terms), entry.go && h('button.btn.go', { type: 'button', onClick: () => { dialog.close(); help.places[entry.go]?.() } }, t('help.go'), icon('right'))))
    const draw = () => {
        const terms = queryTerms(input.value), found = findHelp(input.value)
        field.classList.toggle('filled', !!input.value)
        if (terms.length) return list.replaceChildren(...found.length ? [h('div.help-group', {}, found.map((entry, i) => card(entry, terms, i < 3)))] : [h('p.hint', {}, t('help.none', { q: input.value.trim() }))])
        list.replaceChildren(...TOPICS.map(({ group }) => [group, found.filter(entry => entry.group === group)]).filter(([, items]) => items.length)
            .map(([group, items]) => h('div.help-group', {}, h('h3', {}, t('help.' + group)), items.map(entry => card(entry, [], false)))))
    }
    const field = h('label.search', {}, icon('search'), input, iconButton('x', t('search.clear'), () => { input.value = ''; draw(); input.focus() }))
    draw()
    const dialog = sheet(t('help'), h('div.help', {}, field, list), { wide: true })
    // on a phone the keyboard would cover the topics
    if (platform.kind === 'desktop') input.focus({ preventScroll: true })
    return dialog
}
