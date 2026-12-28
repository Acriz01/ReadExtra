// Viewer for everything that flows: EPUB, MOBI, AZW3, TXT, FB2, and comics.
import '../../vendor/foliate-js/view.js'
import { Overlayer } from '../../vendor/foliate-js/overlayer.js'
import { getViewport } from '../../vendor/foliate-js/fixed-layout.js'
import { convertDocument, getConverter, loadConverter } from '../text/convert.js'
import { collectBlocks, documentSentences, rangeIn } from '../book/sentences.js'
import { chineseScript } from '../text/normalize.js'
import { findInText } from '../book/find.js'
import { detectLanguage } from '../translate/languages.js'
import { SectionTranslation, translateDocument } from '../translate/section.js'
import { readMetadata } from '../book/open.js'
import { contrast, inkOn, isColour, isDark } from '../text/colour.js'
import { layAcross } from '../book/across.js'
import { isPictureBook, isPlainPage, makePage } from '../book/pictures.js'
import { watchPull, watchSwipe } from './pull.js'

export const FONTS = {
    sans: '"Noto Sans TC","Microsoft JhengHei UI","Microsoft JhengHei","PingFang TC","Noto Sans CJK TC","Microsoft YaHei",sans-serif',
    serif: '"Noto Serif TC","Source Han Serif TC","Noto Serif CJK TC","Songti TC","PMingLiU","SimSun",serif',
    kai: '"DFKai-SB","BiauKai","Kaiti TC","STKaiti","KaiTi",cursive',
}
export const THEMES = {
    white: { bg: '#ffffff', fg: '#1d2227', link: '#245c9c' },
    paper: { bg: '#f5eeda', fg: '#3b3428', link: '#7a4b12', force: true },
    green: { bg: '#dde8d8', fg: '#26342a', link: '#2c5f43', force: true },
    dark: { bg: '#262b31', fg: '#c5cad0', link: '#8db7e4', force: true, dark: true },
    black: { bg: '#000000', fg: '#a3a8ae', link: '#7fa6cf', force: true, dark: true },
}
/** The colours of the page, with the ones people chose themselves. */
export const themeOf = ({ theme, ownPaper, ink, ownInk }) => {
    let look = THEMES[theme] ?? THEMES.white
    if (theme === 'own' && isColour(ownPaper)) {
        const dark = isDark(ownPaper)
        look = { bg: ownPaper, fg: inkOn(ownPaper), link: dark ? '#8db7e4' : '#245c9c', force: true, dark }
    }
    const chosen = ink === 'own' ? ownInk : INKS[ink]
    return isColour(chosen) ? { ...look, fg: chosen, force: true } : look
}
export const INKS = { black: '#111111', brown: '#5a3517', blue: '#1b3f73', green: '#1d4d33', grey: '#6b737b', white: '#f2f4f6' }
/** False when the letters would hardly be seen. */
export const canRead = reader => { const { bg, fg } = themeOf(reader); return contrast(bg, fg) >= 3 }
const GAPS = { narrow: 4, normal: 7, wide: 12 }
const MARK_COLOR = '#f2c230'

const styles = settings => {
    const { fontSize, lineHeight, font } = settings, { bg, fg, link, force, dark } = themeOf(settings)
    return [`
    @namespace epub "http://www.idpf.org/2007/ops";
    html { font-size: ${fontSize}px; line-height: ${lineHeight}; }
    `, `
    html, body { background: ${bg} !important; color: ${fg} !important; }
    html { font-size: ${fontSize}px !important; -webkit-text-size-adjust: none; ${FONTS[font] ? `font-family: ${FONTS[font]};` : ''} }
    body { font-size: 1rem; }
    ${force ? 'body * { color: inherit !important; background-color: transparent !important; border-color: currentColor; }' : ''}
    a:any-link { color: ${link} !important; }
    ${FONTS[font] ? `body, body :not(pre, code, kbd, samp, pre *, code *) { font-family: ${FONTS[font]} !important; }` : ''}
    p, li, dd, dt, blockquote, div { line-height: ${lineHeight} !important; }
    p { orphans: 1; widows: 1; }
    pre { white-space: pre-wrap !important; }
    rx-tr { display: block; margin: .3em 0 .1em; opacity: .74; font-weight: normal; font-style: normal; text-transform: none; }
    rx-tr + br { display: none; }
    ${dark ? 'img { filter: brightness(.85); }' : ''}
    /* a page that is only a picture stands in the middle, across both columns */
    html.rx-picture body { column-span: all !important; text-align: center !important; }
    html.rx-picture body * { text-align: center !important; text-indent: 0 !important; float: none !important; margin-left: auto !important; margin-right: auto !important; }
    @media (hover: hover) { img.rx-large { cursor: zoom-in; } }
    ::highlight(rx-speech) { background-color: ${dark ? '#54503a' : '#ffe69a'}; ${dark ? '' : 'color: #1d2227;'} }
    ::highlight(rx-found) { background-color: #ff9d3c; color: #1d2227; }
    `]
}

/** Sizes in px do not follow the reader's font size; rem does. */
const relativeSizes = css => css
    .replace(/(font-size\s*:\s*)([\d.]+)px/gi, (_, p, n) => `${p}${+(n / 16).toFixed(4)}rem`)
    .replace(/(font-size\s*:\s*)([\d.]+)pt/gi, (_, p, n) => `${p}${+(n / 12).toFixed(4)}rem`)

export class ReflowViewer extends EventTarget {
    kind = 'reflow'
    canMark = true
    #view
    #settings
    #marks = []
    #vertical = false
    #side
    #known = false
    /** The lines of this book run downwards, or are likely to. */
    isDownwards = false
    get canLayAcross() { return this.#known }
    #sentences = new Map()
    #tapped = 0
    constructor(container, settings) {
        super()
        this.container = container
        this.#settings = settings
    }
    #emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })) }

    async open(book, { position, marks = [], mode = 'off', translation, rtl, hint, downwards } = {}) {
        this.book = book
        this.#mode = mode
        this.#translation = translation
        this.#marks = marks
        this.language = readMetadata(book).language || 'zh'
        this.isComic = book.rendition?.layout === 'pre-paginated'
        if (!this.isComic && await isPictureBook(book)) {
            this.isComic = book.pictures = true
            book.rendition = { ...book.rendition, layout: 'pre-paginated' }
        }
        // many comics do not say from which side they are read
        const { dir } = book, side = rtl ?? (dir === 'rtl' || dir === 'ltr' ? undefined : hint)
        if (this.isComic && side !== undefined) book.dir = side ? 'rtl' : 'ltr'
        // nor do all books with lines that run downwards; see #onLoad
        this.#side = dir
        // it may open with a picture: such books from East Asia hardly ever have lines that run across
        this.#known = !this.isComic && !!downwards
        this.isDownwards = !this.isComic && (!!downwards || dir === 'rtl' && /^(zh|ja|ko)/i.test(this.language))
        this.#takeSide()
        this.canMark = !this.isComic
        this.canTranslate = this.canSpeak = this.canFind = !!book.sections[0]?.createDocument && !this.isComic
        await loadConverter(this.#settings.convert)
        book.transformTarget?.addEventListener('data', ({ detail }) => {
            if (/css|html|xml/.test(detail.type)) detail.data = Promise.resolve(detail.data)
                .then(data => typeof data === 'string' ? relativeSizes(data) : data)
        })
        // the contents of a comic archive are only its file names
        this.toc = this.isComic && !book.sections[0]?.createDocument ? [] : flattenTOC(book.toc)
        this.container.addEventListener('click', this.#outsideClick)
        await this.#show(position)
    }
    /** The way a comic is shown right now; another one needs another renderer. */
    get #manner() { return this.isComic ? [this.#settings.flow, this.#settings.pages, this.book.dir].join() : '' }
    #shownManner = ''
    async #show(position) {
        const { book } = this
        this.rtl = book.dir === 'rtl'
        this.#shownManner = this.#manner
        if (this.isComic) {
            const { flow, pages } = this.#settings
            book.strip = { vertical: 'y', horizontal: 'x' }[flow] ?? null
            const spread = { single: 'none', double: 'both' }[pages]
            if (spread) book.rendition.spread = spread
            else delete book.rendition.spread
        }
        const view = document.createElement('foliate-view')
        this.container.append(view)
        await view.open(book)
        const before = this.#view
        this.#view = view
        if (before) { before.close(); before.remove() }
        view.addEventListener('load', e => this.#onLoad(e.detail))
        view.addEventListener('relocate', e => this.#onRelocate(e.detail))
        view.addEventListener('external-link', e => {
            e.preventDefault()
            this.#tapped = Date.now()
            this.#emit('external-link', e.detail.href_)
        })
        view.addEventListener('link', () => { this.#tapped = Date.now() })
        view.addEventListener('draw-annotation', ({ detail: { draw } }) => draw(Overlayer.highlight, { color: MARK_COLOR }))
        view.addEventListener('create-overlay', ({ detail: { index } }) => {
            for (const mark of this.#marks) if (this.#indexOf(mark.at) === index) view.addAnnotation({ value: mark.at })
        })
        view.addEventListener('show-annotation', ({ detail: { value, range } }) => {
            this.#tapped = Date.now()
            const mark = this.#marks.find(m => m.at === value)
            if (mark) this.#emit('mark-tap', { mark, rect: this.#rectOf(range) })
        })
        this.#watchPull(document, view)
        // where the browser can only put such pages below each other, a finger going
        // sideways turns them as well
        view.renderer?.addEventListener('swipe', e => this.#emit('turn', e.detail))
        this.apply(this.#settings, true)
        if (book.strip) view.renderer.landing = this.#landing(position)
        await view.init({ lastLocation: position, showTextStart: false })
    }
    // how far down a page of a strip: "@0:40" is 40 % down, as the standard for places in EPUBs has it
    #landing(at) { return Number(/@0:([\d.]+)\)$/.exec(at)?.[1] ?? 0) / 100 || 0 }
    #placed(cfi) {
        if (!this.book.strip) return cfi
        const { index, within } = this.#view.renderer.edge
        cfi = this.#view.getCFI(index)
        return within > .01 ? cfi.replace(/(![^)]*)?\)$/, `!/4@0:${(within * 100).toFixed(1)})`) : cfi
    }
    /** From which side a book of text is read; see also layAcross(). */
    #takeSide() {
        if (this.isComic || !this.isDownwards) return
        const said = this.#side === 'rtl' || this.#side === 'ltr'
        this.book.dir = this.#settings.lines === 'across' ? 'ltr' : said ? this.#side : 'rtl'
    }
    /** From which side a comic is read. */
    async setDirection(rtl) {
        this.book.dir = rtl ? 'rtl' : 'ltr'
        if (this.#manner !== this.#shownManner) await this.#again()
    }
    async #again() {
        await this.#show(this.location?.at)
        this.#emit('settled')
    }
    #outsideClick = e => {
        if (e.target.closest('foliate-view') && Date.now() - this.#pulled > 120) this.#tap(e.clientX, e.clientY)
    }

    // ---- pulling pages with the mouse
    #pulled = 0
    #watchPull(doc, target) {
        const renderer = () => this.#view?.renderer
        // the page follows the pointer, unless the effect or a comic turns it as a whole
        const follows = () => !this.turning || !this.isComic && !this.#settings.turnEffect && !this.stacked
        watchPull(doc, target, {
            start: () => { if (!renderer()) return false; renderer().halt?.() },
            move: (dx, dy) => {
                if (!follows()) return
                this.turning ? renderer().scrollBy(-dx, -dy) : renderer().pan(-dx, -dy)
            },
            end: ({ x, y, vx, vy, flick }) => {
                this.#pulled = Date.now()
                if (!this.turning) return renderer().glide(-vx, -vy)
                const sideways = Math.abs(x) > Math.abs(y), { width } = this.container.getBoundingClientRect()
                const way = sideways && Math.abs(x) > 50 && (x < 0 ? 'right' : 'left')
                // pulled past the middle, the next page is on the screen already
                if (follows() && !flick && (!way || Math.abs(x) > width * .45)) return renderer().snap(0, 0)
                if (way) this.#emit('turn', way)
            },
        })
        // text follows the finger by itself; pages that are pictures need this
        watchSwipe(target, {
            allowed: () => this.isComic && this.turning,
            swipe: way => { this.#pulled = Date.now(); this.#emit('turn', way) },
        })
    }
    get turning() { return this.#settings.flow === 'turn' }
    /** The browser is too old to put these pages side by side; see turn() in reader.js. */
    get stacked() { return !!this.#view?.renderer.stacked }
    /** Scrolls by pixels, smoothly when it is a step of a wheel or a key. */
    roll(dx, dy) { this.#view?.renderer.roll?.(dx, dy) }
    pan(dx, dy) { this.#view?.renderer.pan?.(dx, dy) }
    /** On in the book by so many pixels, whatever direction that is. */
    onward(by, smooth) {
        const step = this.#view?.renderer.backwards ? -by : by, along = this.axis === 'x' ? [step, 0] : [0, step]
        smooth ? this.roll(...along) : this.pan(...along)
    }
    get axis() { return this.#view?.renderer.axis ?? 'x' }
    get atStart() { const { renderer } = this.#view ?? {}; return this.isComic && this.turning ? (this.location?.page ?? 1) <= 1 : !!renderer?.atStart }
    get atEnd() { const { renderer } = this.#view ?? {}; return this.isComic && this.turning ? (this.location?.last ?? 0) >= (this.location?.pages ?? 1) : !!renderer?.atEnd }

    apply(settings, first) {
        this.#settings = settings
        const { renderer } = this.#view
        if (this.isComic) {
            this.resize()
            if (!first && this.#manner !== this.#shownManner) return this.#again()
            return renderer.setAttribute('zoom', 'fit-page')
        }
        this.#layout()
        renderer.setStyles(styles(settings))
        // the pages may stand another way now
        this.#layout()
        if (!first) this.#emit('settled')
    }
    async reconvert(settings) {
        // the text itself changes, so the chapter has to be loaded again
        await loadConverter(settings.convert)
        this.#settings = settings
        await this.#reload()
    }
    /** Lines that run downwards are shown as they are, or across. */
    async setLines(settings) {
        this.#settings = settings
        this.#takeSide()
        await this.#reload()
        this.#emit('settled')
    }
    #reload() { return this.#view.renderer.reload(this.#view.resolveNavigation(this.location.at).anchor) }

    // ---- translation of the chapter on screen
    #translation = null
    #mode = 'off'
    #section = null
    #turned = 0
    /** Some text to tell the language by: from here, or from the first chapters that have any. */
    async sampleText() {
        let text = this.#view.renderer.getContents()[0]?.doc.body.textContent ?? ''
        for (let i = 0; i < this.book.sections.length && text.trim().length < 400 && i < 12; i++) {
            const doc = await this.book.sections[i].createDocument?.()
            text += ' ' + (doc?.body?.textContent ?? '')
        }
        return text
    }
    get translating() { return this.#mode }
    async setTranslation(mode, translation) {
        const before = this.#mode
        this.#section?.stop()
        this.#section = null
        this.#mode = mode
        this.#translation = translation
        if (mode !== 'off' || before !== 'off') await this.#reload()
    }
    #translate(doc, index) {
        this.#section?.stop()
        this.#section = null
        if (this.#mode === 'off') return
        const { renderer } = this.#view
        const section = this.#section = new SectionTranslation({
            doc, mode: this.#mode, translation: this.#translation,
            visible: () => this.range?.startContainer.ownerDocument === doc ? this.range : null,
            // not while a page is turning or text is being selected
            calm: async () => {
                while (Date.now() - this.#turned < 380 || this.#section === section && !doc.getSelection()?.isCollapsed)
                    await new Promise(resolve => setTimeout(resolve, 120))
            },
            onApplied: range => {
                this.#sentences.clear()
                if (range) renderer.scrollToAnchor(range)
            },
            onState: (state, error) => {
                if (this.#section !== section) return
                this.#emit('translate-state', { state, error })
                if (state === 'idle') this.#translateAhead(index, section)
            },
        })
        if (this.#mode === 'only') doc.documentElement.lang = this.#translation.to
    }
    /** The next chapter is prepared while this one is being read. */
    async #translateAhead(index, section) {
        const next = this.book.sections[index + 1]
        if (!next?.createDocument || section.ahead || !section.atEnd) return
        section.ahead = true
        const isCancelled = () => this.#section !== section
        try { await translateDocument(await next.createDocument(), this.#translation, { isCancelled, limit: 24 }) } catch { /* it is tried again there */ }
    }
    /** Translates everything into the file, so that it is all there later. */
    async translateBook(onProgress, isCancelled) {
        const { sections } = this.book
        const total = sections.reduce((sum, { size, linear }) => sum + (linear === 'no' ? 0 : size || 1), 0)
        let done = 0
        for (const section of sections) {
            if (isCancelled()) return
            if (section.linear === 'no' || !section.createDocument) continue
            await translateDocument(await section.createDocument(), this.#translation, { isCancelled })
            done += section.size || 1
            onProgress(done / total)
        }
    }
    resize() {
        if (this.isComic) this.isDouble = this.turning && this.#settings.pages !== 'single' && (this.#settings.pages === 'double' || this.container.clientWidth > this.container.clientHeight)
        else if (this.#view?.renderer) this.#layout()
    }
    #layout() {
        const { width, height } = this.container.getBoundingClientRect()
        if (!width || !height) return
        const { pages, flow, turnEffect, fontSize, margin } = this.#settings
        const { renderer } = this.#view
        // lines that run downwards move the other way round
        const along = { vertical: this.#vertical ? 'x' : 'y', horizontal: this.#vertical ? 'y' : 'x' }[flow]
        const scroll = along === 'y', free = along === 'x'
        const landscape = width > height && width >= 560
        const double = !scroll && !this.#vertical && (pages === 'double' || pages === 'auto' && landscape)
        this.isDouble = double
        const set = (name, value) => {
            if (renderer.getAttribute(name) !== String(value)) renderer.setAttribute(name, value)
        }
        const line = fontSize * 42
        const small = Math.min(width, height) < 560
        set('gap', `${GAPS[margin] ?? 7}%`)
        set('margin', `${scroll ? 24 : small ? 34 : 48}px`)
        set('max-column-count', double ? 2 : 1)
        set('max-column-count-portrait', double ? 2 : 1)
        set('max-block-size', this.#vertical ? `${line * 2}px` : '1600px')
        // two columns must always fit two, one column never gets lines too long to read
        set('max-inline-size', `${Math.round(double ? Math.min(line, width * 0.6) : this.#vertical ? height : line)}px`)
        renderer.toggleAttribute('free', free)
        set('flow', scroll ? 'scrolled' : 'paginated')
        // the page-turning effect shows its own movement
        renderer.toggleAttribute('animated', !turnEffect && !this.stacked && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    }

    /** Comics that are scrolled can be made wider or narrower. */
    get canZoom() { return !!this.book?.strip }
    get zoom() { return this.#view?.renderer.zoom ?? 1 }
    zoomBy(factor) { if (this.canZoom) this.#view.renderer.zoom *= factor }

    #onLoad({ doc, index }) {
        if (/^about:/.test(doc.URL)) console.warn('the chapter was not let in:', index, this.book.sections[index]?.id)
        if (this.book.pictures || this.isComic && isPlainPage(doc, getViewport(doc, this.book.rendition?.viewport))) makePage(doc)
        const { writingMode } = doc.defaultView.getComputedStyle(doc.body)
        const downwards = /^vertical/.test(writingMode) && !this.isComic
        const across = downwards && this.#settings.lines === 'across'
        const vertical = downwards && !across, leftwards = !across && writingMode === 'vertical-rl'
        if (across) layAcross(doc, writingMode)
        if (!this.isComic) {
            // such a book is read from the right, with its pictures and all
            if (downwards && !this.#known) {
                this.#known = this.isDownwards = true
                this.#takeSide()
                this.#emit('downwards')
            }
            this.rtl = leftwards || this.book.dir === 'rtl'
        }
        if (vertical !== this.#vertical) { this.#vertical = vertical; queueMicrotask(() => this.resize()) }
        const convert = getConverter(this.#settings.convert)
        if (convert) convertDocument(doc, convert)
        // the right language gives the right letter shapes and punctuation
        const script = chineseScript(doc.body.textContent.slice(0, 3000))
        if (script) {
            doc.documentElement.lang = script
            this.language = script === 'zh-Hant' ? 'zh-TW' : 'zh-CN'
        } else this.language = detectLanguage(doc.body.textContent, this.language) || this.language
        this.#pictures(doc)
        this.#sentences.clear()
        this.#translate(doc, index)

        this.#watchPull(doc, doc)
        // people press on the cover to go on, not to see it larger
        const isCover = index === this.book.sections.findIndex(section => section.linear !== 'no')
            && (this.isComic ? matchMedia('(hover: hover)').matches : doc.documentElement.classList.contains('rx-picture'))
        doc.addEventListener('click', e => {
            if (e.target.closest?.('a[href]') || !doc.getSelection().isCollapsed || Date.now() - this.#pulled < 120) return
            const { x, y } = this.#outer(doc, e.clientX, e.clientY)
            if (isCover && e.target.closest?.('img, image, svg') && this.turning) return this.#emit('cover')
            // on a phone the edges still turn pages
            const box = this.container.getBoundingClientRect(), across = (x - box.left) / box.width
            if ((matchMedia('(hover: hover)').matches || across > 0.28 && across < 0.72) && this.#openPicture(e.target)) return
            // links and highlights report themselves first
            setTimeout(() => { if (Date.now() - this.#tapped > 80) this.#tap(x, y) })
        })
        doc.addEventListener('keydown', e => this.#emit('key', e))
        doc.addEventListener('wheel', e => this.#emit('wheel', e), { passive: false })
        doc.addEventListener('contextmenu', e => {
            // a long press on a picture
            if (this.isComic || !matchMedia('(hover: hover)').matches && this.#openPicture(e.target)) e.preventDefault()
        })
        const report = () => {
            const selection = doc.getSelection()
            // the page may have been turned meanwhile
            if (!selection) return
            const text = selection.toString().trim()
            if (!text || !selection.rangeCount) return this.#emit('selection', null)
            const range = selection.getRangeAt(0)
            this.selection = { text, at: this.#view.getCFI(index, range) }
            this.#emit('selection', { ...this.selection, rect: this.#rectOf(range) })
        }
        doc.addEventListener('pointerup', () => setTimeout(report, 10))
        doc.addEventListener('selectionchange', () => {
            if (doc.getSelection().isCollapsed) { this.selection = null; this.#emit('selection', null) }
            else {
                const range = doc.getSelection().getRangeAt(0)
                this.selection = { text: doc.getSelection().toString().trim(), at: this.#view.getCFI(index, range) }
            }
        })
    }
    #pictures(doc) {
        if (this.isComic) return
        const all = [...doc.querySelectorAll('img, image')]
        // many covers sit in a drawing that is told to stretch them
        for (const svg of doc.querySelectorAll('svg[preserveAspectRatio^=none]')) if (svg.querySelector('image')) svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
        doc.documentElement.classList.toggle('rx-picture', all.length === 1 && !doc.body.textContent.trim())
        const mark = img => img.classList.toggle('rx-large', this.#isLarge(img) && !img.closest('a[href]'))
        for (const img of all) img.complete === false ? img.addEventListener('load', () => mark(img), { once: true }) : mark(img)
    }
    // not the small ones that stand in for letters and formulas
    #isLarge(img) {
        const { width, height } = img.getBoundingClientRect()
        return width > 70 && height > 70 || img.naturalWidth > 200 && img.naturalHeight > 200
    }
    #openPicture(target) {
        const img = target.closest?.('img, image')
        if (this.isComic || !img || !this.#isLarge(img)) return false
        const src = img.currentSrc || img.src?.baseVal || img.src || img.href?.baseVal
        if (!src) return false
        this.#emit('picture', { src })
        return true
    }
    #outer(doc, x, y) {
        const frame = doc.defaultView.frameElement.getBoundingClientRect()
        const scale = frame.width / (doc.defaultView.innerWidth || frame.width)
        return { x: frame.left + x * (this.isComic ? scale : 1), y: frame.top + y * (this.isComic ? scale : 1) }
    }
    #rectOf(range) {
        const rects = [...range.getClientRects()]
        if (!rects.length) return null
        const doc = range.startContainer.ownerDocument
        const frame = doc.defaultView.frameElement.getBoundingClientRect()
        const { width } = this.container.getBoundingClientRect()
        const visible = rects.filter(r => r.right + frame.left > 0 && r.left + frame.left < width)
        const last = (visible.length ? visible : rects).at(-1), first = (visible.length ? visible : rects)[0]
        return {
            left: Math.min(first.left, last.left) + frame.left, right: Math.max(first.right, last.right) + frame.left,
            top: Math.min(first.top, last.top) + frame.top, bottom: Math.max(first.bottom, last.bottom) + frame.top,
        }
    }
    #tap(x, y) {
        const box = this.container.getBoundingClientRect()
        this.#emit('tap', { x: (x - box.left) / box.width, y: (y - box.top) / box.height })
    }

    #onRelocate({ fraction, tocItem, cfi, range, section }) {
        const { renderer } = this.#view
        const pages = renderer.pages ? renderer.pages - 2 : 0
        const page = Math.max(1, Math.min(pages, renderer.page))
        this.location = {
            fraction: fraction ?? 0, at: this.#placed(cfi), tocTarget: tocItem?.href,
            label: this.toc.length ? tocItem?.label?.trim() ?? '' : '',
            page: this.isComic ? (section?.current ?? 0) + 1 : page,
            pages: this.isComic ? this.book.sections.length : this.#settings.flow !== 'turn' ? 0 : pages,
            wholeBook: this.isComic,
        }
        if (this.isComic) {
            const { location } = this, shown = renderer.shown.map(i => i + 1)
            location.page = shown[0]
            location.last = shown.at(-1)
            location.pageLabel = shown.join('–')
            location.fraction = location.last >= location.pages ? 1 : (location.page - 1) / (location.pages - 1)
        }
        this.range = range
        this.#section?.run()
        if (renderer.feet) {
            const percent = `${(this.location.fraction * 100).toFixed(1).replace(/\.0$/, '')}%`
            const { feet } = renderer
            // isolated, or right-to-left books would show "2 / 1"
            const place = `\u2066${pages > 0 ? `${page} / ${pages}　` : ''}${percent}\u2069`
            const label = getConverter(this.#settings.convert)?.(this.location.label) ?? this.location.label
            if (feet.length > 1) {
                feet[0].textContent = label
                feet[1].textContent = place
            } else if (feet[0]) feet[0].textContent = `${label}　${place}`
        }
        this.#emit('relocate', this.location)
    }

    #turn(way) { this.#turned = Date.now(); return this.#view[way]() }
    next() { return this.#turn('next') }
    prev() { return this.#turn('prev') }
    goLeft() { return this.#turn('goLeft') }
    goRight() { return this.#turn('goRight') }
    goTo(target) {
        if (this.book.strip) this.#view.renderer.landing = this.#landing(target)
        return this.#view.goTo(target)
    }
    goToFraction(fraction) { return this.isComic ? this.#view.goTo(Math.round(fraction * (this.book.sections.length - 1))) : this.#view.goToFraction(fraction) }
    isShown(at) {
        try {
            const { index, anchor } = this.#view.resolveNavigation(at)
            if (this.isComic) return (this.#view.renderer.visible ?? this.#view.renderer.shown).includes(index)
            const [content] = this.#view.renderer.getContents()
            if (content?.index !== index || !this.range) return false
            const range = anchor(content.doc)
            return this.range.comparePoint(range.startContainer, range.startOffset) === 0
        } catch { return false }
    }
    excerpt() {
        try { return (this.range?.toString() ?? '').trim().replace(/\s+/g, ' ').slice(0, 60) } catch { return '' }
    }

    // ---- highlights made by the reader
    #indexOf(at) {
        try { return this.#view.resolveNavigation(at)?.index } catch { return -1 }
    }
    async addMark(mark) {
        if (!this.#marks.includes(mark)) this.#marks.push(mark)
        await this.#view.addAnnotation({ value: mark.at })
        this.#view.deselect()
    }
    async removeMark(mark) {
        const i = this.#marks.indexOf(mark)
        if (i >= 0) this.#marks.splice(i, 1)
        await this.#view.deleteAnnotation({ value: mark.at })
    }

    // ---- search
    async * find(query) {
        const { sections } = this.book
        for (let index = 0; index < sections.length; index++) {
            if (!sections[index].createDocument) continue
            const doc = await sections[index].createDocument()
            const found = []
            for (const block of collectBlocks(doc)) for (const hit of findInText(block.text, query))
                found.push({ ...hit, at: this.#view.getCFI(index, rangeIn(doc, block, hit.start, hit.end)) })
            const label = found.length ? this.#view.getProgressOf(index)?.tocItem?.label?.trim() ?? '' : ''
            yield { done: (index + 1) / sections.length, label, found }
        }
    }
    async showFound(at) {
        await this.goTo(at)
        const { index, anchor } = this.#view.resolveNavigation(at)
        this.#paint('rx-found', index, doc => anchor(doc))
    }
    clearFound() { this.#paint('rx-found') }
    #paint(name, index, getRange) {
        for (const { doc, index: i } of this.#view?.renderer.getContents() ?? []) {
            const { CSS, Highlight } = doc.defaultView
            if (!CSS?.highlights) continue
            CSS.highlights.delete(name)
            if (getRange && i === index) try {
                const range = getRange(doc)
                if (range) CSS.highlights.set(name, new Highlight(range))
            } catch (e) { console.warn(e) }
        }
    }

    // ---- reading aloud: sentence `i` of section `s`
    get speechSections() { return this.book.sections.length }
    /** The language that is read out: the translation when only that is shown. */
    get speechLanguage() { return this.#mode === 'only' ? this.#translation.to : this.#mode === 'both' ? this.#translation.from : this.language }
    // translated text is read a chapter at a time, so fewer sentences are fetched ahead
    get speechAhead() { return this.#mode === 'only' ? 60 : undefined }
    async prepareSpeech() { if (this.#mode === 'only') await this.#section?.all() }
    async speechItems(s) {
        const section = this.book.sections[s]
        if (!section?.createDocument || section.linear === 'no') return []
        const doc = await section.createDocument()
        if (this.#mode === 'only') await translateDocument(doc, this.#translation, { apply: true })
        return documentSentences(doc, this.speechLanguage).map(({ text }, i) => ({ s, i, t: text }))
    }
    speechStart() {
        const [{ index, doc }] = this.#view.renderer.getContents()
        const list = this.#shown(index, doc)
        const visible = this.range
        if (!visible) return { s: index, i: 0 }
        const i = list.findIndex(({ range }) => {
            const r = range()
            return r.compareBoundaryPoints(Range.START_TO_START, visible) >= 0
        })
        return { s: index, i: Math.max(0, i) }
    }
    #shown(index, doc) {
        if (this.#mode === 'only' && !this.#section?.finished) { this.#section?.applyKept(); this.#sentences.clear() }
        if (!this.#sentences.has(index)) this.#sentences.set(index, documentSentences(doc, this.speechLanguage))
        return this.#sentences.get(index)
    }
    async showSpeech({ s, i }) {
        const { renderer } = this.#view
        if (renderer.getContents()[0]?.index !== s) await renderer.goTo({ index: s, anchor: () => 0 })
        const content = renderer.getContents()[0]
        if (content?.index !== s) return
        const range = this.#shown(s, content.doc)[i]?.range()
        if (!range) return
        this.#paint('rx-speech', s, () => range)
        // turn the page only when the voice has left it
        const rect = this.#rectOf(range), box = this.container.getBoundingClientRect()
        const inside = rect && rect.left >= box.left - 2 && rect.left < box.right - 2
            && rect.top >= box.top - 2 && rect.top < box.bottom - 40
        if (!inside) await renderer.scrollToAnchor(range)
    }
    clearSpeech() { this.#paint('rx-speech') }

    destroy() {
        this.#section?.stop()
        this.#section = null
        this.container.removeEventListener('click', this.#outsideClick)
        try { this.#view?.close() } catch (e) { console.warn(e) }
        this.#view?.remove()
        this.book?.destroy?.()
        this.#view = null
    }
}

export const flattenTOC = (items, depth = 0) => (items ?? []).flatMap(({ label, href, subitems }) => [
    { label: label?.trim() || '—', target: href, depth },
    ...flattenTOC(subitems, depth + 1),
])
