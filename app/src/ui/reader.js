// The reading screen around a viewer: toolbars, contents, search, appearance.
import { t } from '../i18n/index.js'
import { store } from '../store.js'
import { openFile, platform } from '../platform/index.js'
import { isPDF, openBook } from '../book/open.js'
import { dirName } from '../library/files.js'
import { log, seconds } from '../log.js'
import { getConverter } from '../text/convert.js'
import { Speech, speaks } from '../speech/index.js'
import { ask, button, choices, compact, copyText, h, iconButton, menu, pushLayer, stepper, toast, toggle } from './dom.js'
import { icon } from './icons.js'
import { canRead, FONTS, INKS, ReflowViewer, THEMES, themeOf } from './reflow.js'
import { PdfViewer } from './pdf-viewer.js'
import { ReaderTranslation } from './translate.js'
import { openImage } from './image-view.js'
import { colourPicker } from './colour-picker.js'
import { canTurn, slidePage, turnLeaf } from './turn-effect.js'

const touch = () => platform.kind === 'android'
const percent = f => `${(f * 100).toFixed(f > 0 && f < 0.1 ? 1 : 0)}%`

// KeyboardEvent.code, as people would say it
const keyName = code => code.replace(/^(Key|Digit)/, '').replace(/^Numpad(.+)/, (_, key) => `${t('keys.numpad')} ${{ Add: '+', Subtract: '−', Multiply: '×', Divide: '÷', Decimal: '.', Enter: 'Enter' }[key] ?? key}`)
    .replace(/^Bracket(Left|Right)$/, (_, side) => side === 'Left' ? '[' : ']').replace(/^(Comma|Period|Slash|Semicolon|Quote|Backquote|Minus|Equal|Backslash)$/, name => ({ Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', Minus: '-', Equal: '=', Backslash: '\\' })[name])
const RESERVED = /^(Escape|Tab|Enter|F1|F5|F11|(Shift|Control|Alt|Meta|OS)(Left|Right)?|CapsLock)$/

export class Reader {
    book = null
    #resize = new ResizeObserver(() => { clearTimeout(this.#resizeTimer); this.#resizeTimer = setTimeout(() => this.viewer?.resize(), 60) })
    #resizeTimer
    #panel = null
    #wheel = { sum: 0, at: 0 }
    #opening = 0
    constructor({ onClose }) {
        this.onClose = onClose
        this.translate = new ReaderTranslation(this)
        this.page = h('div.page')
        this.title = h('div.book-title')
        this.top = h('header.reader-top')
        this.bottom = h('footer.reader-bottom')
        this.side = h('aside.panel')
        this.voice = h('div.speech-bar')
        this.popup = h('div.popup')
        this.arrows = ['left', 'right'].map(side => h(`button.turn-arrow.${side}`, { type: 'button', tabIndex: -1, onClick: () => this.turn(side) }, icon(side)))
        this.el = h('div.reader', {}, this.page, this.arrows, this.side, this.top, this.bottom, this.voice, this.popup)
        this.#resize.observe(this.page)
        new ResizeObserver(() => this.el.style.setProperty('--speech', this.voice.offsetHeight + 'px')).observe(this.voice)
        this.localise()
        platform.onFullscreen(on => { this.fullscreen = on; this.el.classList.toggle('fullscreen', on); this.localise() })
        platform.onHighlight?.(() => this.#markSelection())
        platform.onTranslate?.(() => { const { selection } = this.viewer ?? {}; if (selection?.text) this.#translateSelection(selection.text) })
        this.page.addEventListener('wheel', e => { if (!e.defaultPrevented && e.target.closest('foliate-view')) this.#onWheel(e) }, { passive: false })
        addEventListener('keydown', e => this.#onKey(e))
    }
    get isOpen() { return !!this.book }
    get settings() {
        const { reader } = store.settings
        return this.viewer?.kind === 'pdf' || this.kind === 'pdf' ? { ...reader, pages: reader.pdfPages, flow: reader.pdfFlow } : reader
    }

    localise() {
        this.top.replaceChildren(
            button('back', t('back'), () => this.close(), { className: 'back' }),
            button('toc', t('toc'), () => this.#togglePanel('toc'), { className: 'only-wide', dataset: { panel: 'toc' } }),
            this.title,
            this.markButton = button('bookmark', t('bookmark'), () => this.#toggleBookmark()),
            button('search', t('search'), () => this.#togglePanel('search'), { className: 'only-wide needs-text', dataset: { panel: 'search' } }),
            button('translate', t('translate'), () => this.#togglePanel('translate'), { className: 'only-wide needs-text', dataset: { panel: 'translate' } }),
            button('speak', t('speech'), () => this.startSpeech(), { className: 'only-wide needs-text' }),
            button('text', t('layout'), () => this.#togglePanel('layout'), { className: 'only-wide', dataset: { panel: 'layout' } }),
            button(this.fullscreen ? 'unfull' : 'full', t(this.fullscreen ? 'fullscreen.leave' : 'fullscreen'), () => platform.fullscreen(!this.fullscreen), { className: 'only-wide' }))
        this.slider = h('input', {
            type: 'range', min: 0, max: 1000, value: 0, 'aria-label': t('position'),
            onInput: () => { this.where.textContent = this.#describe(this.slider.value / 1000) },
            onChange: () => this.#jump(() => this.viewer.goToFraction(this.slider.value / 1000)),
        })
        this.where = h('output')
        this.chapter = h('span.chapter')
        this.bottom.replaceChildren(
            h('div.position', {}, this.chapter, this.slider, this.where),
            h('div.tools', {},
                button('toc', t('toc'), () => this.#togglePanel('toc')),
                button('search', t('search'), () => this.#togglePanel('search'), { className: 'needs-text' }),
                button('translate', t('translate'), () => this.#togglePanel('translate'), { className: 'needs-text' }),
                button('speak', t('speech'), () => this.startSpeech(), { className: 'needs-text' }),
                button('text', t('layout'), () => this.#togglePanel('layout'))))
        if (this.isOpen) { this.#showLocation(); this.title.textContent = this.book.t }
        this.#nameArrows()
    }

    // ---- opening and closing
    async open(book, { transient } = {}) {
        const job = ++this.#opening
        this.#cleanUp()
        this.book = book
        this.transient = transient
        this.kind = book.f === 'PDF' ? 'pdf' : 'reflow'
        this.#tab = 'toc'
        const since = performance.now()
        this.title.textContent = book.t
        this.el.classList.add('open', 'loading', 'fresh')
        clearTimeout(this.freshTimer)
        this.#theme()
        this.#setChrome(false)
        this.page.replaceChildren(h('div.message', {}, h('p', {}, t('loading'))))
        this.chapter.textContent = this.where.textContent = ''
        this.slider.value = 0
        this.slider.style.setProperty('--at', 0)
        platform.setOrientation(store.settings.orientation)
        const state = store.state(book.id)
        let viewer
        try {
            const file = await openFile(book.p, book.s)
            const pdf = await isPDF(file)
            this.kind = this.el.dataset.kind = pdf ? 'pdf' : 'reflow'
            const opened = pdf ? file : await openBook(file, book.p)
            if (job !== this.#opening) return
            this.page.replaceChildren()
            viewer = this.viewer = pdf ? new PdfViewer(this.page, this.settings) : new ReflowViewer(this.page, this.settings)
            this.#listen(viewer)
            await this.translate.begin(book, transient)
            await viewer.open(opened, {
                mode: this.translate.mode, translation: this.translate.translation,
                rtl: state.rtl, hint: this.#sideOfOthers(book), downwards: state.down,
                // text files: the place counts from the beginning when their chapters are found differently now
                position: state.at && /TXT|WORD/.test(book.f) && state.n !== opened.sections?.length ? { fraction: state.f || 0 } : state.at, marks: state.marks ?? [],
                password: wrong => ask(t('pdf.password'), { type: 'password', hint: wrong ? t('pdf.wrong') : book.t }),
            })
            if (job !== this.#opening) return viewer.destroy()
            log(`opened ${book.p} (${Math.round(book.s / 1024)} KB), ${seconds(since)}`)
            // on a phone the arrows lie over the text, so they only show the way at first
            if (compact()) this.freshTimer = setTimeout(() => this.el.classList.remove('fresh'), 5000)
            if (state.rtl === undefined && viewer.rtl && (pdf || viewer.isComic)) store.setState(book.id, { rtl: true })
        } catch (error) {
            if (job !== this.#opening) return
            console.warn(book.p, error)
            viewer?.destroy()
            this.viewer = null
            return this.#failed(error)
        }
        this.el.classList.remove('loading')
        this.el.classList.toggle('no-text', !viewer.canFind)
        platform.setMarkLabel(viewer.canMark ? t('mark') : '')
        platform.setTranslateLabel(viewer.canTranslate ? t('translate') : '')
        this.#nameArrows()
        this.#stayAwake()
        // the voice went on while the page was asleep: continue from there
        if (state.speech) {
            await viewer.showSpeech(state.speech).catch(() => {})
            viewer.clearSpeech()
            store.setState(book.id, { speech: undefined })
        }
        this.#showLocation()
        if (touch() && !store.settings.seenHint) {
            store.set({ seenHint: true })
            this.#setChrome(true)
            toast(t('hint.tap'))
        }
    }
    #failed(error) {
        this.el.classList.remove('loading')
        const code = ['missing', 'drm', 'locked', 'password', 'empty', 'unsupported'].includes(error?.code) ? error.code : 'damaged'
        if (code === 'missing' && !this.transient) {
            // gone from the folder: so it leaves the library too, without a dialog
            this.close()
            toast(t('error.missing'))
            store.refresh()
            return
        }
        this.page.replaceChildren(h('div.message', {}, h('h1', {}, t('error.title')), h('p', {}, t('error.' + code)),
            code === 'damaged' && error?.message && h('p.hint', {}, t('error.reason', { e: error.message })),
            button('back', t('back'), () => this.close(), { className: 'primary' })))
    }
    #cleanUp() {
        this.speech?.destroy()
        this.speech = null
        this.voice.classList.remove('open')
        this.#closePanel()
        this.#hidePopup()
        this.picture?.close()
        this.translate.end()
        this.viewer?.destroy()
        this.viewer = null
        this.page.replaceChildren()
        this.back = null
    }
    close() {
        if (!this.isOpen) return
        this.#opening++
        this.#cleanUp()
        store.flush()
        this.book = null
        clearTimeout(this.awakeTimer)
        platform.keepScreenOn(false)
        platform.setMarkLabel('')
        platform.setTranslateLabel('')
        this.el.className = 'reader'
        if (touch()) { platform.fullscreen(false); platform.setOrientation('auto'); platform.setBars(document.documentElement.dataset.theme === 'dark') }
        this.onClose()
    }

    #listen(viewer) {
        const on = (name, run) => viewer.addEventListener(name, ({ detail }) => { if (this.viewer === viewer) run(detail) })
        on('relocate', location => {
            this.#stayAwake()
            if (location.at) store.setState(this.book.id, { at: location.at, f: location.fraction, last: Date.now(), ...(/TXT|WORD/.test(this.book.f) && { n: viewer.book.sections.length }), ...(this.transient && { path: this.book.p }) })
            this.#showLocation()
            if (!this.speech?.active) this.#hidePopup()
        })
        on('downwards', () => this.#downwards())
        on('translate-state', state => this.translate.onState(state))
        on('toc', () => { if (this.#panel === 'toc') this.#drawPanel() })
        on('tap', tap => this.#onTap(tap))
        on('cover', () => { if (this.popup.classList.contains('open')) this.#hidePopup(); else this.turn('next') })
        on('turn', side => this.turn(side))
        on('picture', ({ src }) => {
            this.#hidePopup()
            this.picture?.close()
            this.picture = openImage(this.el, src, () => { this.picture = null })
        })
        on('wheel', e => this.#onWheel(e))
        on('key', e => this.#onKey(e))
        on('selection', selection => this.#onSelection(selection))
        on('mark-tap', ({ mark, rect }) => this.#showPopup(rect, [
            ['copy', t('copy'), () => this.#copy(mark.text)],
            ['trash', t('mark.remove'), () => this.#removeMark(mark)],
        ]))
        on('external-link', url => {
            if (!/^https?:/i.test(url)) return
            toast(url.length > 60 ? url.slice(0, 60) + '…' : url, t('link.open'), () => platform.openExternal(url))
        })
    }

    /** The volumes of a series usually lie in one folder and are read from the same side. */
    #sideOfOthers(book) {
        const known = store.visible.filter(b => b.id !== book.id && b.f === book.f && dirName(b.p) === dirName(book.p) && store.state(b.id).rtl !== undefined)
            .sort((a, b) => (store.state(b.id).last ?? 0) - (store.state(a.id).last ?? 0))
        return known.length ? store.state(known[0].id).rtl : undefined
    }

    /** The screen stays on while somebody turns pages, and may sleep after ten quiet minutes. */
    #stayAwake() {
        clearTimeout(this.awakeTimer)
        const listening = this.speech?.active
        platform.keepScreenOn(!listening)
        if (!listening) this.awakeTimer = setTimeout(() => platform.keepScreenOn(false), 600000)
    }

    // ---- where are we
    #describe(f) {
        const { pages, wholeBook } = this.viewer?.location ?? {}
        return wholeBook ? `${Math.round(f * (pages - 1)) + 1} / ${pages}` : percent(f)
    }
    #showLocation() {
        const { viewer } = this
        const location = viewer?.location
        if (!location) return
        this.slider.value = Math.round(location.fraction * 1000)
        this.slider.style.setProperty('--at', location.fraction)
        this.chapter.textContent = location.label
        this.where.textContent = location.wholeBook
            ? `${location.pageLabel ?? location.page} / ${location.pages}`
            : [location.pages > 0 && !compact() && t('position.chapter', { a: location.page, b: location.pages }), percent(location.fraction)].filter(Boolean).join('　')
        const marked = this.#bookmarksHere().length > 0
        this.markButton.setAttribute('aria-pressed', String(marked))
        this.markButton.classList.toggle('on', marked)
        const { turning, atStart, atEnd } = viewer
        this.#nameArrows()
        this.el.classList.toggle('turns', !!turning)
        // a cover has nothing before it, so only the arrow onwards is shown
        for (const [i, arrow] of this.arrows.entries()) arrow.hidden = !turning || ((i === 0) !== !!viewer.rtl ? atStart : atEnd)
        if (this.#panel === 'toc') this.#highlightTOC()
        if (this.#panel === 'translate' && this.kind === 'pdf' && this.translate.mode !== 'off' && this.#shownPage !== location.pageLabel) this.#drawPanel()
        this.#shownPage = location.pageLabel
    }
    #shownPage
    #nameArrows() {
        for (const [i, arrow] of this.arrows.entries()) {
            const label = t((i === 0) !== !!this.viewer?.rtl ? 'keys.prev' : 'keys.next')
            arrow.title = label
            arrow.setAttribute('aria-label', label)
        }
    }
    // ---- turning pages: 'next', 'prev', or the side the page is taken from
    async turn(way) {
        const { viewer } = this
        if (!viewer?.location) return
        this.el.classList.remove('fresh')
        const next = way === 'next' || way === (viewer.rtl ? 'left' : 'right')
        const go = () => next ? viewer.next() : viewer.prev()
        const { turnEffect } = this.settings
        // panels and menus lie over the page and would be hidden by the paper
        const free = !this.#panel && !this.chrome && !this.popup.classList.contains('open') && !this.picture
        if (!turnEffect && !viewer.stacked || !viewer.turning || !free || !canTurn() || (next ? viewer.atEnd : viewer.atStart)) return go()
        // as soon as the other page is there; the viewer itself waits a little longer.
        // Nothing is drawn meanwhile, so waiting for a frame would be waiting for ever.
        const arrived = () => new Promise(resolve => {
            const done = () => { viewer.removeEventListener('relocate', done); clearTimeout(late); resolve() }
            const late = setTimeout(done, 1500)
            viewer.addEventListener('relocate', done)
            go()
        })
        if (!turnEffect) return slidePage(this.page, arrived, next !== !!viewer.rtl)
        await turnLeaf(this.page, arrived, { forward: next !== !!viewer.rtl, spread: !!viewer.isDouble, onto: next })
    }
    goTo(at) { if (this.viewer) this.#jump(() => this.viewer.goTo(at)) }
    /** Go somewhere far away, but offer the way back. */
    async #jump(go) {
        const from = this.viewer?.location?.at
        await go()
        this.#hideFound()
        if (from && from !== this.viewer?.location?.at)
            toast(t('jumped'), t('jump.back'), () => this.viewer?.goTo(from))
    }

    // ---- bookmarks and highlights
    get #bookmarks() { return store.state(this.book.id).bookmarks ?? [] }
    #bookmarksHere() { return this.book ? this.#bookmarks.filter(b => this.viewer?.isShown(b.at)) : [] }
    #toggleBookmark() {
        const { viewer } = this
        if (!viewer?.location) return
        const here = this.#bookmarksHere()
        const list = this.#bookmarks
        if (here.length) for (const { at } of here) store.dropNote(this.book.id, 'bookmarks', at)
        else {
            const { at, fraction, label } = viewer.location
            store.setState(this.book.id, { bookmarks: [...list, { at, f: fraction, label, text: viewer.excerpt(), time: Date.now() }] })
        }
        toast(t(here.length ? 'bookmark.removed' : 'bookmark.added'))
        this.#showLocation()
        if (this.#panel === 'toc') this.#drawPanel()
    }
    async #markSelection() {
        const { viewer } = this
        const { selection } = viewer ?? {}
        if (!viewer?.canMark || !selection?.at) return
        const mark = { at: selection.at, text: selection.text, f: viewer.location.fraction, label: viewer.location.label, time: Date.now() }
        store.setState(this.book.id, { marks: [...(store.state(this.book.id).marks ?? []), mark] })
        await viewer.addMark(mark)
        this.#hidePopup()
    }
    async #removeMark(mark) {
        store.dropNote(this.book.id, 'marks', mark.at)
        await this.viewer.removeMark(mark)
        this.#hidePopup()
        if (this.#panel === 'toc') this.#drawPanel()
    }
    #copy(text) {
        copyText(text)
        this.#hidePopup()
    }
    #onSelection(selection) {
        if (this.popup.classList.contains('text') && !selection) return
        // Android shows its own menu, to which the shell adds "highlight"
        if (touch()) return
        if (!selection?.rect || !selection.text) return this.#hidePopup()
        this.#showPopup(selection.rect, [
            ['copy', t('copy'), () => this.#copy(selection.text)],
            this.viewer.canMark && selection.at && ['marker', t('mark'), () => this.#markSelection()],
            this.viewer.canTranslate && ['translate', t('translate'), () => this.#translateSelection(selection.text, selection.rect)],
            ['search', t('search.inside'), () => { this.#hidePopup(); this.#openSearch(selection.text.slice(0, 40)) }],
        ])
    }
    #showPopup(rect, actions) {
        if (!rect) return
        this.popup.replaceChildren(...actions.filter(Boolean).map(([name, label, run]) => button(name, label, run)))
        this.popup.classList.remove('text')
        this.popup.classList.add('open')
        this.#placePopup(rect)
    }
    #placePopup(rect) {
        const { width, height } = this.popup.getBoundingClientRect()
        const x = Math.max(8, Math.min(innerWidth - width - 8, (rect.left + rect.right) / 2 - width / 2))
        const y = rect.top - height - 10 > 50 ? rect.top - height - 10 : Math.min(innerHeight - height - 10, rect.bottom + 10)
        Object.assign(this.popup.style, { left: x + 'px', top: y + 'px' })
    }
    #hidePopup() { this.popup.classList.remove('open', 'text') }
    #translateSelection(text, rect) {
        rect ??= { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight * 0.4, bottom: innerHeight * 0.4 }
        this.translate.selection(text, (answer, failed) => {
            if (!this.isOpen) return
            this.#showPopup(rect, [])
            this.popup.classList.add('text')
            this.popup.replaceChildren(h('p', { className: failed ? 'error' : '' }, answer ?? t('translate.busy')),
                h('div.actions', {}, answer && !failed && button('copy', t('copy'), () => this.#copy(answer)), button('x', t('close'), () => this.#hidePopup())))
            this.#placePopup(rect)
        })
    }

    // ---- toolbars on phones: a tap in the middle shows or hides them
    #setChrome(on) {
        this.chrome = on
        this.el.classList.toggle('chrome', on)
        if (!touch()) return
        platform.fullscreen(!on)
        platform.setBars(on ? document.documentElement.dataset.theme === 'dark' : !!themeOf(this.settings).dark)
        this.releaseChrome?.()
        this.releaseChrome = on ? pushLayer(() => this.#setChrome(false)) : null
    }
    #onTap({ x }) {
        if (this.popup.classList.contains('open')) return this.#hidePopup()
        if (this.#panel && (compact() || this.#panel === 'layout' || this.#panel === 'translate' && this.kind !== 'pdf')) return this.#closePanel()
        if (this.chrome) return this.#setChrome(false)
        const edge = compact() ? 0.3 : 0.18
        const { turning } = this.viewer
        if (turning && x < edge) return this.turn('left')
        if (turning && x > 1 - edge) return this.turn('right')
        if (compact() || this.fullscreen) this.#setChrome(true)
    }
    #onWheel(e) {
        const { viewer } = this
        if (!viewer) return
        if (e.ctrlKey) {
            if (viewer.canZoom) { e.preventDefault(); viewer.zoomBy(Math.exp(-e.deltaY / 500)) }
            return
        }
        if (!viewer.turning) {
            if (viewer.kind === 'pdf') return
            e.preventDefault()
            // one step of a wheel moves in either direction; a trackpad knows both
            const across = Math.abs(e.deltaX) > Math.abs(e.deltaY), unit = e.deltaMode === 1 ? 36 : 1
            const by = (across ? e.deltaX : e.deltaY) * unit, smooth = Math.abs(by) >= 50
            // sideways means the side itself, down means on in the book
            if (across && viewer.axis === 'x') return smooth ? viewer.roll(by, 0) : viewer.pan(by, 0)
            return viewer.onward(by, smooth)
        }
        e.preventDefault()
        const now = Date.now()
        if (now - this.#wheel.at > 400) this.#wheel.sum = 0
        // trackpads send a stream of tiny steps, wheels one big one
        if (now - this.#wheel.turned < 260) { this.#wheel.at = now; return }
        this.#wheel.sum += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
        this.#wheel.at = now
        if (Math.abs(this.#wheel.sum) < 40) return
        this.turn(this.#wheel.sum > 0 ? 'next' : 'prev')
        this.#wheel.sum = 0
        this.#wheel.turned = now
    }
    #onKey(e) {
        if (!this.viewer || document.querySelector('.scrim, .menu-layer')) return
        if (this.keyWanted) {
            e.preventDefault()
            if (e.code === 'Escape' || e.code && !RESERVED.test(e.code)) this.keyWanted(e)
            return
        }
        const typing = /^(input|textarea|select)$/i.test(e.target?.localName) && e.target.type !== 'range'
        const command = e.ctrlKey || e.metaKey
        const run = action => { e.preventDefault(); action() }
        if (this.picture) {
            if (e.key === 'Escape') run(() => this.picture.close())
            else if (['+', '=', '-'].includes(e.key)) run(() => this.picture.zoom(e.key === '-' ? 1 / 1.5 : 1.5))
            return
        }
        if (command && e.key.toLowerCase() === 'f') return run(() => this.#openSearch())
        if (command && ['=', '+', '-'].includes(e.key)) return run(() => this.#resizeText(e.key === '-' ? -1 : 1))
        if (e.key === 'F11') return run(() => platform.fullscreen(!this.fullscreen))
        if (typing || command || e.altKey) return
        const { viewer } = this, { turnKeys } = store.settings
        if (e.code && e.code === turnKeys.prev) return run(() => this.turn('prev'))
        if (e.code && e.code === turnKeys.next) return run(() => this.turn('next'))
        // while scrolling, the arrows that point along the text move it a little, the others a whole screen
        const arrow = { ArrowLeft: ['x', -1, 'left'], ArrowRight: ['x', 1, 'right'], ArrowUp: ['y', -1, 'prev'], ArrowDown: ['y', 1, 'next'] }[e.key]
        if (arrow) {
            const [axis, sign, way] = arrow
            if (e.target?.type === 'range' && this.side.contains(e.target)) return
            return run(() => viewer.turning || axis !== viewer.axis ? this.turn(way) : viewer.roll(axis === 'x' ? sign * 110 : 0, axis === 'y' ? sign * 110 : 0))
        }
        switch (e.key) {
            case 'PageUp': return run(() => this.turn('prev'))
            case 'PageDown': return run(() => this.turn('next'))
            case ' ': if (e.target?.localName === 'button') return
                return run(() => this.turn(e.shiftKey ? 'prev' : 'next'))
            case 'Home': return run(() => this.#jump(() => viewer.goToFraction(0)))
            case 'End': return run(() => this.#jump(() => viewer.goToFraction(1)))
            case 'Escape':
                if (this.#panel) return run(() => this.#closePanel())
                if (this.fullscreen) return run(() => platform.fullscreen(false))
        }
    }
    #resizeText(by) {
        if (this.viewer.canZoom) return this.viewer.zoomBy(by > 0 ? 1.2 : 1 / 1.2)
        if (this.viewer.isComic) return
        this.#change({ fontSize: Math.max(12, Math.min(48, store.settings.reader.fontSize + by)) })
    }

    // ---- panels: contents, search, appearance
    #togglePanel(name) { this.#panel === name ? this.#closePanel() : this.#openPanel(name) }
    openPanel(name) { this.#hidePopup(); this.#openPanel(name) }
    redraw(name) { if (this.#panel === name) this.#drawPanel() }
    #openPanel(name) {
        this.#closePanel()
        this.#panel = name
        this.el.dataset.panel = name
        this.#release = pushLayer(() => this.#closePanel())
        if (compact()) this.el.classList.remove('chrome')
        for (const b of this.top.querySelectorAll('[data-panel]')) b.setAttribute('aria-pressed', String(b.dataset.panel === name))
        this.#drawPanel()
        this.side.classList.add('open')
    }
    #release
    #closePanel() {
        if (!this.#panel) return
        this.#release?.()
        this.keyWanted?.()
        this.#panel = null
        delete this.el.dataset.panel
        this.side.classList.remove('open')
        this.#searching = null
        this.#hideFound()
        for (const b of this.top.querySelectorAll('[data-panel]')) b.setAttribute('aria-pressed', 'false')
        if (this.chrome) this.#setChrome(false)
    }
    #drawPanel() {
        const titles = { toc: t('toc'), search: t('search.inside'), layout: t('layout'), translate: t('translate') }
        const body = h('div.panel-body')
        this.side.replaceChildren(h('header', {}, h('h2', {}, titles[this.#panel]), iconButton('x', t('close'), () => this.#closePanel())), body)
        ;({ toc: () => this.#drawTOC(body), search: () => this.#drawSearch(body), layout: () => this.#drawLayout(body), translate: () => this.translate.draw(body) })[this.#panel]()
    }
    #tab = 'toc'
    #drawTOC(body) {
        const { viewer } = this
        const marks = store.state(this.book.id).marks ?? []
        const tabs = [['toc', t('toc.chapters')], ['bookmarks', t('bookmark')], viewer.canMark && ['marks', t('mark')]].filter(Boolean)
        if (!tabs.some(([name]) => name === this.#tab)) this.#tab = 'toc'
        const list = h('div.toc-list')
        const go = target => { if (compact()) this.#closePanel(); this.#jump(() => viewer.goTo(target)) }
        const convert = getConverter(this.settings.convert) ?? (x => x)
        if (this.#tab === 'toc') {
            list.append(...viewer.toc.map(({ label, target, depth }) => h('button', {
                type: 'button', dataset: { target: String(target) }, style: { paddingInlineStart: `${16 + depth * 16}px` }, onClick: () => go(target),
            }, convert(label))))
            this.translate.labels(viewer.toc.map(({ label }) => label), (label, text) => {
                if (text !== label) viewer.toc.forEach((item, i) => { if (item.label === label) list.children[i]?.append(h('small', {}, text)) })
            })
            if (!viewer.toc.length) list.append(h('p.hint', {}, t('toc.none')))
        } else {
            const items = this.#tab === 'bookmarks' ? this.#bookmarks : marks
            list.append(...[...items].sort((a, b) => a.f - b.f).map(item => h('div.note', {},
                h('button', { type: 'button', onClick: () => go(item.at) }, h('small', {}, [item.label, percent(item.f)].filter(Boolean).join('　')), h('span', {}, item.text || item.label || percent(item.f))),
                iconButton('trash', t('remove'), () => {
                    if (this.#tab === 'marks') return this.#removeMark(item)
                    store.dropNote(this.book.id, 'bookmarks', item.at)
                    this.#showLocation()
                    this.#drawPanel()
                }))))
            if (!items.length) list.append(h('p.hint', {}, t(this.#tab === 'bookmarks' ? 'bookmark.none' : touch() ? 'mark.none.touch' : 'mark.none')))
        }
        body.append(h('div.tabs', { role: 'tablist' }, tabs.map(([name, label]) => h('button', {
            type: 'button', role: 'tab', 'aria-selected': String(name === this.#tab), onClick: () => { this.#tab = name; this.#drawPanel() },
        }, label))), list)
        this.#highlightTOC(true)
    }
    #highlightTOC(scroll) {
        const target = String(this.viewer?.location?.tocTarget)
        for (const el of this.side.querySelectorAll('.toc-list > button')) {
            const now = el.dataset.target === target
            if (now === el.classList.contains('now')) continue
            el.classList.toggle('now', now)
            if (now && scroll) el.scrollIntoView({ block: 'center' })
        }
    }

    #searching = null
    #hideFound() { this.viewer?.clearFound?.() }
    #openSearch(query) {
        if (this.#panel !== 'search') this.#openPanel('search')
        const input = this.side.querySelector('input')
        if (query) { input.value = query; input.form.requestSubmit() } else { input.focus(); input.select() }
    }
    #drawSearch(body) {
        const input = h('input.field', { type: 'search', placeholder: t('search.word'), enterKeyHint: 'search', value: this.lastQuery ?? '' })
        const status = h('p.hint', { role: 'status' })
        const list = h('div.found-list')
        const search = async () => {
            const query = this.lastQuery = input.value.trim()
            const run = this.#searching = {}
            list.replaceChildren()
            if (!query) return
            input.blur()
            let count = 0
            const convert = getConverter(this.settings.convert) ?? (x => x)
            for await (const { done, label, page, found } of this.viewer.find(query)) {
                if (this.#searching !== run) return
                count += found.length
                status.textContent = t(done < 1 ? 'search.running' : 'search.found', { n: count, p: Math.round(done * 100) })
                if (found.length && count <= 2000) list.append(h('h3', {}, page ? t('page.n', { n: page }) : convert(label)), ...found.map(hit => h('button', {
                    type: 'button', onClick: e => {
                        list.querySelector('.now')?.classList.remove('now')
                        e.currentTarget.classList.add('now')
                        if (compact()) { this.side.classList.remove('open'); this.#panel = null; this.#release?.() }
                        const from = this.viewer.location.at
                        this.viewer.showFound(hit.at, hit.hit).then(() => { if (compact()) toast(t('jumped'), t('jump.back'), () => { this.#hideFound(); this.viewer?.goTo(from) }) })
                    },
                }, convert(hit.before), h('mark', {}, convert(hit.match)), convert(hit.after))))
                // let the page breathe between chapters
                await new Promise(resolve => setTimeout(resolve))
            }
            status.textContent = count ? t('search.found', { n: count }) : t(this.viewer.isScan ? 'search.scan' : 'search.none', { q: query })
        }
        body.append(h('form.search-form', { onSubmit: e => { e.preventDefault(); search() } }, input, h('button.btn.primary', { type: 'submit' }, t('search'))), status, list)
        setTimeout(() => input.focus(), 50)
    }

    #change(patch) {
        store.setReader(patch)
        this.#theme()
        this.viewer?.apply(this.settings)
    }
    #theme() {
        const theme = themeOf(store.settings.reader)
        this.el.style.setProperty('--page', theme.bg)
        this.el.style.setProperty('--page-ink', theme.fg)
        this.el.dataset.tone = theme.dark ? 'dark' : 'light'
        this.el.dataset.paper = store.settings.reader.theme
    }
    /** The book turns out to have lines that run downwards. */
    #downwards() {
        store.setState(this.book.id, { down: true })
        if (store.settings.seenLines || store.settings.reader.lines !== 'book') return
        store.set({ seenLines: true })
        // after the hint about tapping, if that is there as well
        const { book } = this
        setTimeout(() => this.book === book && store.settings.reader.lines === 'book' && toast(t('lines.hint'), t('lines.change'), () => this.#setLines('across')), document.querySelector('.toast') ? 3400 : 600)
    }
    async #setLines(lines) {
        store.setReader({ lines })
        await this.viewer?.setLines(this.settings)
        this.#showLocation()
    }
    #drawLayout(body) {
        const { reader, orientation } = store.settings
        const pdf = this.viewer.kind === 'pdf', comic = this.viewer.isComic
        const pagesKey = pdf ? 'pdfPages' : 'pages'
        const card = (...rows) => {
            const list = rows.flat().filter(Boolean)
            if (list.length) body.append(h('section.group', {}, list))
        }
        const flowKey = pdf ? 'pdfFlow' : 'flow', flow = reader[flowKey]
        const hard = h('p.hint.warning', { hidden: canRead(reader) }, t('layout.hard'))
        const colour = patch => { this.#change(patch); hard.hidden = canRead(store.settings.reader) }

        card(!pdf && !comic && [
            this.viewer.canLayAcross && choices(t('layout.lines'), ['book', 'across'].map(value => ({ value, label: t('lines.' + value) })), reader.lines, lines => this.#setLines(lines)),
            stepper(t('layout.size'), { value: reader.fontSize, min: 12, max: 48, step: 1, onChange: fontSize => this.#change({ fontSize }) }),
            this.#colourRow(t('layout.ink'), [{ value: 'auto', label: t('ink.auto') }, ...Object.entries(INKS).map(([value, ink]) => ({ value, label: t('ink.' + value), dot: ink }))],
                reader.ink, 'ownInk', value => colour({ ink: value }), ownInk => colour({ ink: 'own', ownInk })),
            stepper(t('layout.line'), { value: reader.lineHeight, min: 1.2, max: 2.8, step: 0.1, format: v => v.toFixed(1), onChange: lineHeight => this.#change({ lineHeight }) }),
            choices(t('layout.font'), ['book', ...Object.keys(FONTS)].filter(f => f !== 'kai' || !touch()).map(value => ({
                value, label: t('font.' + value), style: { fontFamily: FONTS[value] ?? '' },
            })), reader.font, font => this.#change({ font })),
            /^zh/i.test(this.viewer.language) && choices(t('layout.convert'), ['none', 'trad', 'simp'].map(value => ({ value, label: t('convert.' + value) })), reader.convert, async convert => {
                store.setReader({ convert })
                await this.viewer.reconvert(this.settings)
            })],
        (pdf || comic) && h('div.setting', { className: 'setting zoom' }, h('span.setting-label', {}, t('layout.zoom')), h('div.stepper', {},
            h('button', { type: 'button', 'aria-label': '−', onClick: () => this.viewer.zoomBy(1 / 1.25) }, '−'), h('output', {}, h('button.reset', { type: 'button', onClick: () => this.viewer.zoomBy(1 / this.viewer.zoom) }, t('layout.fit'))),
            h('button', { type: 'button', 'aria-label': '＋', onClick: () => this.viewer.zoomBy(1.25) }, '＋'))))

        if (comic) body.lastChild.hidden = flow === 'turn'
        card(this.#colourRow(t('layout.colour'), Object.entries(THEMES).map(([value, { bg, fg }]) => ({ value, label: t('theme.' + value), className: 'swatch', style: { background: bg, color: fg } })),
            reader.theme, 'ownPaper', theme => colour({ theme }), ownPaper => colour({ theme: 'own', ownPaper })), !pdf && !comic && hard,
            pdf && [choices(t('layout.pdf'), ['auto', 'keep', 'all'].map(value => ({ value, label: t('pdf.' + value) })), reader.pdfColours, pdfColours => this.#change({ pdfColours })), h('p.hint', {}, t('pdf.colours.hint'))])

        const effect = h('div', {}, toggle(t('layout.effect'), !!reader.turnEffect, turnEffect => this.#change({ turnEffect }), t('layout.effect.hint')))
        const pages = h('div', {}, choices(t('layout.pages'), ['auto', 'single', 'double'].map(value => ({ value, label: t('pages.' + value) })), reader[pagesKey],
            value => this.#change({ [pagesKey]: value })), h('p.hint', {}, t('pages.hint')))
        // while scrolling there are no pages next to each other and none that turn
        const suits = flow => {
            effect.inert = flow !== 'turn'
            pages.inert = pdf || comic ? flow !== 'turn' : flow === 'vertical'
        }
        suits(flow)
        card(pages, effect)

        card(choices(t('layout.flow'), ['turn', 'vertical', 'horizontal'].map(value => ({ value, label: t('flow.' + value) })), flow, value => {
            suits(value)
            this.#change({ [flowKey]: value })
            if (comic) body.querySelector('.zoom').closest('.group').hidden = value === 'turn'
            this.#showLocation()
        }), (pdf || comic) && [choices(t('layout.side'), ['ltr', 'rtl'].map(value => ({ value, label: t('side.' + value) })), this.viewer.rtl ? 'rtl' : 'ltr', async value => {
            store.setState(this.book.id, { rtl: value === 'rtl' })
            await this.viewer.setDirection(value === 'rtl')
            this.#nameArrows()
            this.#showLocation()
        }), h('p.hint', {}, t('side.hint'))], !touch() && this.#keyRow())

        card(!pdf && !comic && choices(t('layout.margin'), ['narrow', 'normal', 'wide'].map(value => ({ value, label: t('margin.' + value) })), reader.margin, margin => this.#change({ margin })),
            touch() && choices(t('layout.rotate'), ['auto', 'sensor', 'portrait', 'landscape'].map(value => ({ value, label: t('rotate.' + value) })), orientation, value => {
                store.set({ orientation: value })
                platform.setOrientation(value)
            }))
    }
    /** Ready colours, and one of one's own with the picker below it. */
    #colourRow(label, options, value, ownKey, onPick, onOwn) {
        const place = h('div.own-colour')
        const own = store.settings.reader[ownKey]
        const row = choices(label, [...options.map(({ dot, ...option }) => dot ? { ...option, className: 'dotted', style: { '--dot': dot } } : option),
            { value: 'own', label: t('colour.own'), className: 'dotted own', style: { '--dot': own } }], value, picked => {
            if (picked !== 'own') { place.replaceChildren(); return onPick(picked) }
            if (place.firstChild) return place.replaceChildren()
            onOwn(store.settings.reader[ownKey])
            place.replaceChildren(colourPicker(store.settings.reader[ownKey], colour => {
                row.querySelector('.own')?.style.setProperty('--dot', colour)
                onOwn(colour)
            }))
        })
        return [row, place]
    }
    /** Two keys of one's own, next to the ones that always work. */
    #keyRow() {
        const row = h('div.setting.keys')
        const draw = () => {
            const { turnKeys } = store.settings
            const one = (name, arrow) => {
                const set = code => { store.set({ turnKeys: { ...store.settings.turnKeys, [name]: code } }); draw() }
                const key = h('button.choice', { type: 'button', 'aria-label': t('keys.' + name), onClick: () => {
                    key.textContent = t('keys.press')
                    key.classList.add('waiting')
                    this.keyWanted = e => {
                        this.keyWanted = null
                        if (e && e.code !== 'Escape') {
                            // one key cannot turn both ways
                            const other = name === 'prev' ? 'next' : 'prev'
                            if (store.settings.turnKeys[other] === e.code) store.set({ turnKeys: { ...store.settings.turnKeys, [other]: '' } })
                            return set(e.code)
                        }
                        draw()
                    }
                } }, turnKeys[name] ? keyName(turnKeys[name]) : t('keys.add'))
                return h('div.key', {}, h('span', {}, t('keys.' + name)), h('kbd', {}, arrow), key, turnKeys[name] && iconButton('x', t('remove'), () => set('')))
            }
            row.replaceChildren(h('span.setting-label', {}, t('keys.title'), h('small', {}, t('keys.hint'))), h('div.key-list', {}, one('prev', '←'), one('next', '→')))
        }
        draw()
        return row
    }

    // ---- reading aloud
    async startSpeech() {
        if (this.speech?.active) return
        this.#closePanel()
        this.#setChrome(false)
        this.el.classList.remove('fresh')
        const speech = this.speech = new Speech(this.viewer, this.book)
        speech.addEventListener('state', () => this.#drawSpeech())
        speech.addEventListener('stop', () => { this.voice.classList.remove('open'); this.viewer?.resize() })
        speech.addEventListener('end', () => toast(t('speech.end')))
        speech.addEventListener('sleep', () => this.#drawSpeech())
        speech.addEventListener('error', ({ detail }) => toast(t('speech.error', { e: detail.message })))
        try { await speech.start() }
        catch (error) {
            speech.destroy()
            this.speech = null
            toast(t(error.code === 'no-text' ? 'speech.notext' : 'speech.novoice'))
        }
    }
    #drawSpeech() {
        const { speech } = this
        if (!speech?.active) return
        const { rate } = store.settings.speech
        const speed = by => {
            speech.setRate(Math.max(0.5, Math.min(3, +(store.settings.speech.rate + by).toFixed(1))))
            this.#drawSpeech()
        }
        this.voice.replaceChildren(
            h('div.controls', {},
                button('previous', t('speech.previous'), () => speech.skip(-1)),
                button(speech.playing ? 'pause' : 'play', t(speech.playing ? 'speech.pause' : 'speech.play'), () => speech.toggle(), { className: 'primary' }),
                button('next', t('speech.next'), () => speech.skip(1))),
            h('div.stepper', { role: 'group', 'aria-label': t('speech.rate') },
                h('button', { type: 'button', 'aria-label': t('speech.slower'), onClick: () => speed(-0.1) }, '−'),
                h('output', {}, t('speech.speed', { n: rate.toFixed(1) })),
                h('button', { type: 'button', 'aria-label': t('speech.faster'), onClick: () => speed(0.1) }, '＋')),
            h('div.controls', {},
                button('timer', speech.sleep ? t('speech.minutes', { n: speech.sleep }) : t('speech.timer'), e => menu([0, 15, 30, 45, 60, 90].map(minutes => ({
                    label: minutes ? t('speech.minutes', { n: minutes }) : t('speech.timer.off'), checked: speech.sleep === minutes,
                    run: () => { speech.setSleep(minutes); this.#drawSpeech() },
                })), e.currentTarget, t('speech.timer'))),
                button('speak', t('speech.voice'), async e => {
                    const at = e.currentTarget
                    const voices = await speech.voices()
                    const fits = voices.filter(v => speaks(v.lang, speech.language))
                    menu((fits.length ? fits : voices).slice(0, 60).map(({ id, name, lang }) => ({
                        label: `${name}（${lang}）`, checked: id === store.settings.speech.voice, run: () => speech.setVoice(id),
                    })), at, t('speech.voice'))
                }),
                button('x', t('speech.stop'), () => speech.stop())))
        this.voice.classList.add('open')
    }

    /** Android back button and Escape: true when something was closed. */
    up() {
        if (!this.isOpen) return false
        if (this.picture) { this.picture.close(); return true }
        this.close()
        return true
    }
}
