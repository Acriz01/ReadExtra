// The "Translate" panel in the reader, and the list of translation packs.
import { t, language } from '../i18n/index.js'
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { packs } from '../translate/packs.js'
import { BookTranslation, targetLanguage, translators } from '../translate/index.js'
import { detectLanguage, languageName } from '../translate/languages.js'
import { button, choices, h, toast } from './dom.js'

const nameOf = code => languageName(code, language())
const megabytes = bytes => `${Math.max(1, Math.round(bytes / 1048576))} MB`
const base = code => code.split('-')[0]

export const picker = (label, codes, value, onPick, first) => {
    const collator = new Intl.Collator(language())
    // the languages of the interface come first, the rest in alphabetical order
    const near = [language(), 'en', 'zh-Hant', 'zh-Hans', 'ja'].filter((code, i, all) => codes.includes(code) && all.indexOf(code) === i)
    const rest = codes.filter(code => !near.includes(code)).sort((a, b) => collator.compare(nameOf(a), nameOf(b)))
    const select = h('select.field', { 'aria-label': label, onChange: () => onPick(select.value) },
        first && h('option', { value: first.value }, first.label), [...near, ...rest].map(code => h('option', { value: code }, nameOf(code))))
    select.value = value
    return h('label.pick-language', {}, h('span', {}, label), select)
}

/** A download with its progress; `onDone` runs when every pack is there. */
const downloadBox = (list, onDone) => {
    const total = list.reduce((sum, pack) => sum + pack.size, 0)
    const bar = h('progress', { max: 1, value: 0 }), note = h('span')
    const box = h('div.download')
    const names = list.map(({ from, to }) => t('translate.direction', { from: nameOf(from), to: nameOf(to) })).join('、')
    const idle = error => box.replaceChildren(...[
        h('p', {}, t('translate.need', { name: names })), error && h('p.error', {}, t('plugin.download', { e: error })),
        button('download', t('translate.download', { size: megabytes(total) }), run, { className: 'primary' }),
        h('p.hint', {}, t('translate.need.hint'))].filter(Boolean))
    const busy = () => { box.replaceChildren(h('p', {}, t('translate.downloading', { name: names })), bar, note); draw() }
    const draw = () => {
        const done = list.reduce((sum, pack) => sum + (packs.progress(pack)?.done ?? (packs.installed.some(p => p.from === pack.from && p.to === pack.to) ? pack.size : 0)), 0)
        bar.value = done / total
        note.textContent = `${megabytes(done)} / ${megabytes(total)}`
    }
    const run = async () => {
        busy()
        packs.addEventListener('progress', draw)
        try {
            for (const pack of list) await packs.download(pack)
            onDone()
        } catch (error) { console.warn(error); idle(error.message === 'checksum' ? t('translate.checksum') : error.message) }
        finally { packs.removeEventListener('progress', draw) }
    }
    if (list.some(pack => packs.progress(pack))) {
        busy()
        const follow = () => {
            draw()
            if (!packs.busy) { packs.removeEventListener('progress', follow); packs.removeEventListener('change', follow); if (box.isConnected) onDone() }
        }
        packs.addEventListener('progress', follow)
        packs.addEventListener('change', follow)
    } else idle()
    return box
}

/** Everything about translating the open book. */
export class ReaderTranslation {
    mode = 'off'
    #state = 'idle'
    #error = null
    #job = null
    constructor(reader) {
        this.reader = reader
        const keep = () => this.translation?.flush()
        addEventListener('beforeunload', keep)
        document.addEventListener('visibilitychange', () => { if (document.hidden) keep() })
    }

    /** Before the book is shown: goes on the way it was left last time. */
    async begin(book, transient) {
        this.end()
        this.book = book
        this.translation = new BookTranslation(book, transient)
        await Promise.all([this.translation.load(), packs.init()])
        const { mode = 'off', from = '' } = store.state(book.id).tr ?? {}
        this.from = from
        if (mode === 'off' || !from) return
        this.translation.use(from, targetLanguage())
        if (this.translation.service !== 'local' || packs.route(from, targetLanguage())) this.mode = mode
    }
    end() {
        this.#job && (this.#job.cancelled = true)
        this.#job = null
        this.translation?.flush()
        this.translation = this.book = null
        this.mode = 'off'
        this.#state = 'idle'
        this.#error = null
        this.wanted = null
    }
    get viewer() { return this.reader.viewer }
    async #source() {
        if (this.from) return this.from
        const { viewer, book } = this
        const text = await viewer.sampleText()
        if (this.book !== book) return ''
        return this.from = detectLanguage(text, viewer.language)
    }
    #remember() { store.setState(this.book.id, { tr: { mode: this.mode, from: this.from } }) }

    async setMode(mode) {
        this.#error = null
        this.mode = mode
        this.#state = 'idle'
        if (mode !== 'off') {
            const { book } = this
            await this.#source()
            if (this.book !== book) return
            this.translation.use(this.from, targetLanguage())
            if (await this.#obstacle()) { this.wanted = mode; this.mode = 'off'; return this.reader.redraw('translate') }
        }
        this.wanted = null
        this.#remember()
        await this.viewer.setTranslation?.(this.mode, this.translation)
        this.reader.redraw('translate')
        this.reader.redraw('toc')
    }
    onState({ state, error }) {
        this.#state = state
        this.#error = error ?? null
        if (error) {
            console.warn(error)
            toast(t('translate.failed', { e: error.message }))
        }
        this.#showState?.()
    }
    #showState

    /** What stands in the way: { text } or { list } of packs, or null. */
    async #obstacle() {
        const { from } = this, to = targetLanguage()
        if (!from) return { text: t('translate.unknown') }
        if (from === to) return { text: t('translate.same', { name: nameOf(to) }) }
        if (base(from) === base(to)) return { text: t('translate.convert') }
        if (this.translation.service !== 'local') return null
        try {
            const list = await packs.missing(from, to)
            if (!list) return { text: t('translate.nopack', { from: nameOf(from), to: nameOf(to) }) }
            return list.length ? { list } : null
        } catch (error) { return { text: t('translate.offline', { e: error.message }) } }
    }

    async draw(body) {
        const { viewer } = this, pdf = viewer.kind === 'pdf'
        if (!viewer.canTranslate) return body.append(h('p.hint', {}, t(pdf ? 'translate.scan' : 'translate.notext')))
        await this.#source()
        // the book may have been closed meanwhile
        if (!body.isConnected || !this.translation) return
        const to = targetLanguage()
        this.translation.use(this.from, to)
        const codes = packs.languages()
        const again = async () => { await this.setMode(this.wanted ?? this.mode) }
        const obstacle = h('div.obstacle'), state = h('p.hint.state', { role: 'status' })
        const modes = pdf ? [['off', 'translate.off'], ['both', 'translate.on']] : [['off', 'translate.off'], ['both', 'translate.both'], ['only', 'translate.only']]
        body.append(...[
            choices(t('translate.show'), modes.map(([value, key]) => ({ value, label: t(key) })), this.wanted ?? this.mode, mode => this.setMode(mode)),
            h('div.languages', {},
                picker(t('translate.from'), codes, this.from, from => { this.from = from; this.#remember(); again() }, !this.from && { value: '', label: t('translate.pick') }),
                picker(t('translate.to'), codes, to, value => { store.set({ translate: { ...store.settings.translate, to: value } }); again() })),
            translators().length > 1 && choices(t('translate.service'), translators().map(({ id, name }) => ({ value: id, label: name ?? t('translate.local') })), this.translation.service, service => {
                store.set({ translate: { ...store.settings.translate, service } })
                again()
            }),
            obstacle, state,
        ].filter(Boolean))
        const problem = await this.#obstacle()
        if (!body.isConnected) return
        if (problem && (this.wanted || problem.list)) obstacle.append(problem.list ? downloadBox(problem.list, () => this.setMode(this.wanted ?? 'both')) : h('p.notice', {}, problem.text))
        this.#showState = () => {
            state.textContent = this.#error ? t('translate.failed', { e: this.#error.message }) : this.mode !== 'off' && this.#state === 'busy' ? t('translate.busy')
                : ''
            state.classList.toggle('error', !!this.#error)
        }
        this.#showState()
        if (this.mode !== 'off') {
            if (pdf) await this.#drawPages(body)
            else body.append(this.#wholeBook())
        }
        if (!this.translation) return
        if (!pdf || this.mode === 'off') body.append(h('p.hint', {}, t(this.translation.service === 'local' ? 'translate.hint' : 'translate.hint.service')))
    }

    /** Doing the whole book at once, for reading later or on the move. */
    #wholeBook() {
        const box = h('div.whole')
        const draw = () => {
            if (this.#job) box.replaceChildren(h('p', {}, t('translate.whole.running', { p: Math.floor(this.#job.done * 100) })), h('progress', { max: 1, value: this.#job.done }),
                button('x', t('cancel'), () => { this.#job.cancelled = true; this.#job = null; draw() }))
            else box.replaceChildren(h('div.actions.left', {}, button('download', t('translate.whole'), run),
                this.translation.count > 0 && button('undo', t('translate.again'), async () => {
                    this.translation.forget()
                    await this.viewer.setTranslation(this.mode, this.translation)
                    draw()
                })))
        }
        const run = async () => {
            const job = this.#job = { done: 0, cancelled: false }
            draw()
            try {
                await this.viewer.translateBook(done => { job.done = done; if (this.#job === job) draw() }, () => job.cancelled)
                if (!job.cancelled) toast(t('translate.whole.done'))
            } catch (error) { if (!job.cancelled) toast(t('translate.failed', { e: error.message })) }
            if (this.#job === job) { this.#job = null; this.translation?.flush(); draw() }
        }
        draw()
        return box
    }
    /** PDF pages cannot be rewritten, so the translation stands next to them. */
    async #drawPages(body) {
        const { viewer, translation } = this
        const list = h('div.translated')
        body.append(list)
        const run = this.pages = {}
        const current = () => this.pages === run && list.isConnected
        try {
            for (const { n, paragraphs } of await viewer.pageParagraphs()) {
                if (!current()) return
                list.append(h('h3', {}, t('page.n', { n })))
                if (!paragraphs.length) list.append(h('p.hint', {}, t('translate.scan')))
                for (let i = 0; i < paragraphs.length; i += 3) {
                    const part = paragraphs.slice(i, i + 3)
                    const rows = part.map(text => h('p.pending', { lang: this.from }, text))
                    list.append(...rows)
                    const texts = await translation.run(part)
                    if (!current()) return
                    rows.forEach((row, k) => { row.className = ''; row.lang = translation.to; row.textContent = texts[k] })
                }
            }
            viewer.translatePages?.(translation, () => !current())
        } catch (error) { if (current()) this.onState({ state: 'error', error }) }
    }

    // ---- chapter titles
    /** Calls each(title, translation) for every title, the kept ones at once. */
    async labels(texts, each) {
        const { translation } = this, missing = []
        if (this.mode === 'off') return
        for (const text of new Set(texts)) {
            const kept = translation.get(text)
            kept === undefined ? missing.push(text) : each(text, kept)
        }
        for (let i = 0; i < missing.length; i += 16) {
            const part = missing.slice(i, i + 16)
            const answers = await translation.run(part).catch(() => null)
            if (!answers || this.translation !== translation || this.mode === 'off') return
            part.forEach((text, k) => each(text, answers[k]))
        }
    }

    // ---- a selected phrase
    async selection(text, show) {
        const from = detectLanguage(text, await this.#source()) || await this.#source()
        const to = targetLanguage()
        const { translation } = this
        const same = base(from) === base(to)
        if (!from || same && base(from) === 'en') return this.reader.openPanel('translate')
        // a phrase already in the reader's language is more useful the other way round
        const direction = same ? { from, to: 'en' } : { from, to }
        const own = new BookTranslation(this.book, true)
        own.use(direction.from, direction.to)
        if (own.service === 'local' && !packs.route(direction.from, direction.to)) {
            if (!same) this.from = from
            this.wanted = null
            return this.reader.openPanel('translate')
        }
        show(null)
        try {
            const kept = translation.from === direction.from && translation.to === direction.to ? translation : own
            const parts = text.split(/\n+/).filter(part => part.trim()).slice(0, 40)
            show((await kept.run(parts)).join('\n'))
        } catch (error) { show(t('translate.failed', { e: error.message }), true) }
    }
}

/** 設定 → 進階 → 本地翻譯模組 */
export const packSettings = () => {
    const box = h('div.packs')
    let from = 'en', to = targetLanguage() === 'en' ? 'zh-Hant' : targetLanguage()
    const draw = () => {
        const adding = h('div')
        const offer = async () => {
            adding.replaceChildren(h('p.hint', {}, t('translate.checking')))
            const now = from + to
            let content
            try {
                const list = from === to || base(from) === base(to) ? null : await packs.missing(from, to)
                content = !list ? h('p.hint', {}, t('translate.nopack', { from: nameOf(from), to: nameOf(to) }))
                    : list.length ? downloadBox(list, draw) : h('p.hint', {}, t('translate.have'))
            } catch (error) { content = h('p.error', {}, t('translate.offline', { e: error.message })) }
            if (now === from + to) adding.replaceChildren(content)
        }
        const codes = packs.languages()
        box.replaceChildren(
            h('div.pack-list', {}, packs.installed.map(pack => h('div.folder-row', {}, h('span', {}, t('translate.direction', { from: nameOf(pack.from), to: nameOf(pack.to) }), ' ', h('small.inline', {}, megabytes(pack.size))),
                pack.builtIn ? h('small.inline', {}, t('translate.builtin')) : button(null, t('remove'), () => { packs.remove(pack); draw() })))),
            h('div.languages', {}, picker(t('translate.from'), codes, from, code => { from = code; offer() }), picker(t('translate.to'), codes, to, code => { to = code; offer() })),
            adding, h('div.actions.left', {}, button('plus', t('plugin.file'), async () => {
                const file = await platform.pickPlugin(t('translate.packs'))
                if (!file) return
                try {
                    await packs.install(file.name, file.data)
                    toast(t('translate.installed'))
                    draw()
                } catch (error) { toast(t('translate.invalid', { e: error.message })) }
            })))
        offer()
    }
    draw()
    return box
}
