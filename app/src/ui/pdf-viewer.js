// PDF viewer: one page, two pages or continuous scrolling, with zoom, text
// selection, search and reading aloud.
import { openPdf } from '../book/pdf.js'
import { splitSentences } from '../book/sentences.js'
import { findInText } from '../book/find.js'
import { paragraphsOf } from '../book/paragraphs.js'
import { detectLanguage } from '../translate/languages.js'
import { plain } from '../text/normalize.js'
import { themeOf } from './reflow.js'
import { watchPull } from './pull.js'

// Where the pictures of a page are, as parts of the page, from the corners that
// PDF.js reports. Stencils are left out: that is how scanned letters are kept.
const boxesOf = corners => {
    const boxes = []
    for (let i = 0; i + 5 < (corners?.length ?? 0); i += 6) {
        const [x0, y0, x1, y1, x2, y2] = corners.subarray(i, i + 6), x3 = x1 + x2 - x0, y3 = y1 + y2 - y0
        const clamp = v => Math.max(0, Math.min(1, v))
        const x = clamp(Math.min(x0, x1, x2, x3)), y = clamp(Math.min(y0, y1, y2, y3))
        const w = clamp(Math.max(x0, x1, x2, x3)) - x, h = clamp(Math.max(y0, y1, y2, y3)) - y
        if (w > 0 && h > 0) boxes.push({ x, y, w, h })
    }
    return boxes
}
/** The part of the page that pictures cover, whether or not they overlap. */
const coverage = boxes => {
    const N = 24
    let hit = 0
    for (let i = 0; i < N * N; i++) {
        const x = (i % N + .5) / N, y = (Math.floor(i / N) + .5) / N
        if (boxes.some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) hit++
    }
    return hit / N / N
}
// drawings on white look right inside a dark page, photos do not
const isPhoto = (canvas, { x, y, w, h }) => {
    const small = document.createElement('canvas')
    small.width = small.height = 24
    const context = small.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, x * canvas.width, y * canvas.height, w * canvas.width, h * canvas.height, 0, 0, 24, 24)
    const { data } = context.getImageData(0, 0, 24, 24)
    let white = 0
    for (let i = 0; i < data.length; i += 4) if (Math.min(data[i], data[i + 1], data[i + 2]) > 228) white++
    return white < 24 * 24 * .5
}

const MAX_PIXELS = 16e6
const GAP = 12

export class PdfViewer extends EventTarget {
    kind = 'pdf'
    canSpeak = true
    canFind = true
    canTranslate = true
    canMark = false
    canZoom = true
    rtl = false
    speechSections = 0
    toc = []
    #settings
    #doc
    #pdfjs
    #sizes = []
    #texts = new Map()
    #views = new Map()
    #page = 1
    #zoom = 1
    #stage
    #spread
    #lastTurn = 0
    #close
    #highlight = {}
    constructor(container, settings) {
        super()
        this.container = container
        this.#settings = settings
    }
    #emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })) }

    async open(file, { position, password, rtl, hint } = {}) {
        const { pdfjs, doc, close } = await openPdf(file, password)
        this.#close = close
        this.#pdfjs = pdfjs
        this.#doc = doc
        this.speechSections = doc.numPages
        const first = (await doc.getPage(1)).getViewport({ scale: 1 })
        this.#sizes = Array(doc.numPages + 1).fill(null)
        this.#sizes[1] = { w: first.width, h: first.height }
        this.#stage = document.createElement('div')
        this.#stage.className = 'pdf-stage'
        this.#stage.tabIndex = -1
        this.container.append(this.#stage)
        this.#listen()
        const declared = (await doc.getViewerPreferences().catch(() => null))?.Direction
        this.rtl = rtl ?? (declared === 'R2L' || !declared && hint !== undefined && await this.#isPictures() && hint)
        this.#page = Math.max(1, Math.min(doc.numPages, Number(String(position ?? '').replace('p', '')) || 1))
        this.apply(this.#settings)
        this.#loadOutline()
        this.#measure().catch(() => {}) // closed in the meantime
    }
    // a comic or a scan: no words on a page near the middle
    async #isPictures() {
        const { items } = await (await this.#doc.getPage(Math.ceil(this.pages / 2))).getTextContent()
        return items.reduce((sum, { str = '' }) => sum + str.trim().length, 0) < 30
    }
    /** From which side the pages follow each other. */
    setDirection(rtl) { this.rtl = rtl; this.layout() }
    get pages() { return this.#doc.numPages }
    #size(n) { return this.#sizes[n] ?? this.#sizes[1] }

    // page sizes of the whole document, a few at a time; only odd ones matter
    async #measure() {
        const first = this.#sizes[1]
        let differs = false
        for (let n = 2; n <= this.pages && this.#doc; n++) {
            if (this.#sizes[n]) continue
            const v = (await this.#doc.getPage(n)).getViewport({ scale: 1 })
            this.#sizes[n] = { w: v.width, h: v.height }
            if (Math.abs(v.width - first.w) > 1 || Math.abs(v.height - first.h) > 1) differs = true
            if (n % 20 === 0) await new Promise(resolve => setTimeout(resolve, 30))
            if (n > 1500) break
        }
        if (differs && this.#doc) this.layout()
    }
    async #loadOutline() {
        const outline = await this.#doc.getOutline().catch(() => null)
        const list = []
        const walk = async (items, depth) => {
            for (const item of items ?? []) {
                if (!this.#doc || list.length > 3000) return
                let page = null
                try {
                    const dest = typeof item.dest === 'string' ? await this.#doc.getDestination(item.dest) : item.dest
                    const ref = dest?.[0]
                    page = typeof ref === 'number' ? ref + 1 : ref ? await this.#doc.getPageIndex(ref) + 1 : null
                } catch { /* a broken entry is simply left out */ }
                if (page) list.push({ label: item.title.trim() || '—', target: 'p' + page, page, depth })
                await walk(item.items, depth + 1)
            }
        }
        await walk(outline, 0)
        if (!this.#doc) return
        this.toc = list
        this.#emit('toc')
        this.#report()
    }

    // ---- layout
    get scrolling() { return this.#settings.flow !== 'turn' }
    get turning() { return !this.scrolling }
    get #sideways() { return this.#settings.flow === 'horizontal' }
    get axis() { return this.#sideways ? 'x' : 'y' }
    // the place and the length of the window, along the way the pages stand
    get #at() { return this.#sideways ? Math.abs(this.#stage.scrollLeft) : this.#stage.scrollTop }
    set #at(value) { this.#sideways ? this.#stage.scrollLeft = this.#way * value : this.#stage.scrollTop = value }
    // -1 when going on in the book means going to the left
    get #way() { return this.rtl && this.#sideways ? -1 : 1 }
    get #length() { return this.#sideways ? this.#stage.clientWidth : this.#stage.clientHeight }
    get atStart() { return this.#page <= 1 }
    get atEnd() { return this.#shownPages.at(-1) >= this.pages }
    get isDouble() {
        const { pages } = this.#settings
        const { width, height } = this.container.getBoundingClientRect()
        return pages === 'double' || pages === 'auto' && width > height && width >= 560
    }
    apply(settings) {
        this.#settings = settings
        const theme = themeOf(settings)
        const look = theme.dark ? 'dark' : settings.theme === 'white' ? 'plain' : 'tint'
        this.container.dataset.pdf = settings.pdfColours === 'keep' ? 'plain' : look
        // comics, photos and scans keep their colours, unless people want everything changed
        this.container.classList.toggle('keep-pictures', settings.pdfColours !== 'all')
        this.layout()
        for (const view of this.#views.values()) view.pictures?.()
    }
    resize() { this.layout() }
    layout() {
        if (!this.#doc) return
        this.#stage.replaceChildren()
        this.#stage.classList.toggle('scrolling', this.scrolling)
        this.#stage.classList.toggle('sideways', this.scrolling && this.#sideways)
        this.#stage.classList.toggle('rtl', this.rtl)
        if (this.scrolling) {
            this.#forget()
            for (const view of this.#views.values()) view.cancel?.()
            this.#views.clear()
            this.#layoutScroll()
        }
        else this.#layoutSpread()
        this.#report()
    }
    /** First page of the spread that shows page n; a cover stands alone. */
    #spreadOf(n) {
        if (!this.isDouble || n === 1) return n === 1 || !this.isDouble ? [n] : [1]
        const left = n % 2 ? n - 1 : n
        return left + 1 <= this.pages ? [left, left + 1] : [left]
    }
    #layoutSpread() {
        const { width, height } = this.#stage.getBoundingClientRect()
        const list = this.#spread = this.#spreadOf(this.#page)
        const pad = Math.min(width, height) < 560 ? 0 : 16
        const draw = pages => {
            const w = pages.reduce((sum, n) => sum + this.#size(n).w, 0)
            const h = Math.max(...pages.map(n => this.#size(n).h))
            const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h) * this.#zoom
            return pages.map(n => {
                const key = `${n}@${scale.toFixed(4)}`
                let drawn = this.#drawn.get(key)
                if (!drawn) {
                    for (const [other, { n: page }] of this.#drawn) if (page === n) this.#forget(other)
                    drawn = { n, el: this.#placeholder(n, scale) }
                    this.#drawn.set(key, drawn)
                    this.#render(n, scale, drawn.el)
                }
                return drawn.el
            })
        }
        const box = document.createElement('div')
        box.className = 'pdf-spread'
        box.append(...draw(list))
        this.#stage.append(box)
        this.#stage.classList.toggle('zoomed', this.#zoom > 1.01)

        // the neighbours are drawn ahead, so turning a page shows it at once
        const near = new Set(list)
        for (const key of [...this.#drawn.keys()]) if (Math.abs(this.#drawn.get(key).n - this.#page) > 3) this.#forget(key)
        clearTimeout(this.#ahead)
        if (this.#zoom <= 1.01) this.#ahead = setTimeout(() => {
            if (!this.#doc || this.scrolling) return
            for (const n of [list.at(-1) + 1, list[0] - 1])
                if (n >= 1 && n <= this.pages && !near.has(n)) draw(this.#spreadOf(n))
        }, 250)
    }
    #drawn = new Map()
    #ahead
    #forget(key) {
        if (key === undefined) { for (const each of [...this.#drawn.keys()]) this.#forget(each); return }
        const { n } = this.#drawn.get(key)
        this.#views.get(n)?.cancel?.()
        this.#views.delete(n)
        this.#drawn.delete(key)
    }
    #placeholder(n, scale) {
        const el = document.createElement('div')
        el.className = 'pdf-page'
        el.dataset.page = n
        const { w, h } = this.#size(n)
        el.style.width = Math.floor(w * scale) + 'px'
        el.style.height = Math.floor(h * scale) + 'px'
        el.style.setProperty('--total-scale-factor', scale)
        el.style.setProperty('--scale-round-x', '1px')
        el.style.setProperty('--scale-round-y', '1px')
        return el
    }
    #offsets = []
    #layoutScroll() {
        // clientWidth and clientHeight leave out the scroll bar
        const across = this.#sideways ? this.#stage.clientHeight : this.#stage.clientWidth
        // side by side the pages are as high as the window, one below the other as wide
        const target = Math.floor((this.#sideways ? across : Math.min(across, 1000)) * this.#zoom)
        const box = document.createElement('div')
        box.className = 'pdf-column'
        let end = 0
        this.#offsets = [0]
        for (let n = 1; n <= this.pages; n++) {
            const { w, h } = this.#size(n)
            this.#offsets[n] = end
            end += Math.floor(this.#sideways ? w * target / h : h * target / w) + GAP
        }
        this.#offsets.push(end)
        const width = Math.max(across, target)
        Object.assign(box.style, this.#sideways ? { width: end + 'px', height: width + 'px' } : { height: end + 'px', width: width + 'px' })
        this.#stage.append(box)
        this.#column = { box, target, width }
        this.#at = this.#offsets[this.#page] + this.#within * (this.#offsets[this.#page + 1] - this.#offsets[this.#page])
        this.#stage[this.#sideways ? 'scrollTop' : 'scrollLeft'] = (width - across) / 2
        this.#fillColumn()
    }
    #column
    #within = 0
    #fillColumn() {
        const { box, target, width } = this.#column
        const from = this.#at - this.#length, to = this.#at + this.#length * 2
        const wanted = new Set()
        for (let n = this.#pageAt(from); n <= this.pages && this.#offsets[n] < to; n++) wanted.add(n)
        for (const el of [...box.children]) {
            const n = Number(el.dataset.page)
            if (wanted.has(n)) { wanted.delete(n); continue }
            this.#views.get(n)?.cancel?.()
            this.#views.delete(n)
            el.remove()
        }
        for (const n of wanted) {
            const scale = target / this.#size(n)[this.#sideways ? 'h' : 'w']
            const el = this.#placeholder(n, scale)
            el.style.position = 'absolute'
            el.style[this.#sideways ? this.rtl ? 'right' : 'left' : 'top'] = this.#offsets[n] + 'px'
            el.style[this.#sideways ? 'top' : 'left'] = (width - target) / 2 + 'px'
            box.append(el)
            this.#render(n, scale, el)
        }
    }
    #pageAt(y) {
        let a = 1, b = this.pages
        while (a < b) {
            const mid = Math.ceil((a + b) / 2)
            if (this.#offsets[mid] <= y) a = mid
            else b = mid - 1
        }
        return a
    }

    async #render(n, scale, el) {
        const view = {}
        this.#views.set(n, view)
        let cancelled = false
        view.cancel = () => { cancelled = true; view.task?.cancel(); view.layer?.cancel() }
        try {
            const page = await this.#doc.getPage(n)
            if (cancelled) return
            const viewport = page.getViewport({ scale })
            let ratio = Math.min(devicePixelRatio || 1, 3)
            ratio = Math.min(ratio, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)))
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.floor(viewport.width * ratio))
            canvas.height = Math.max(1, Math.floor(viewport.height * ratio))
            view.task = page.render({
                canvas, viewport, recordImages: true, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0],
            })
            await view.task.promise
            if (cancelled) return
            el.prepend(canvas)
            el.classList.add('ready')
            const boxes = boxesOf(page.imageCoordinates ?? view.task.imageCoordinates)
            el.classList.toggle('picture', coverage(boxes) > .5)
            // photos among the text: laid over the page as they are, where that is changed
            view.pictures = () => {
                view.pictures = null
                if (this.container.dataset.pdf === 'plain' || el.classList.contains('picture')) return
                for (const box of boxes) {
                    if (box.w * box.h < .006 || !isPhoto(canvas, box)) continue
                    const copy = document.createElement('canvas')
                    const x = Math.round(box.x * canvas.width), y = Math.round(box.y * canvas.height)
                    copy.width = Math.max(1, Math.round(box.w * canvas.width))
                    copy.height = Math.max(1, Math.round(box.h * canvas.height))
                    copy.className = 'photo'
                    copy.getContext('2d').drawImage(canvas, x, y, copy.width, copy.height, 0, 0, copy.width, copy.height)
                    for (const [side, value] of [['left', x / canvas.width], ['top', y / canvas.height], ['width', copy.width / canvas.width], ['height', copy.height / canvas.height]]) copy.style[side] = value * 100 + '%'
                    canvas.after(copy)
                }
            }
            if (this.container.dataset.pdf !== 'plain') view.pictures()
            const layer = document.createElement('div')
            layer.className = 'textLayer'
            view.layer = new this.#pdfjs.TextLayer({ textContentSource: await page.getTextContent(), container: layer, viewport })
            await view.layer.render()
            if (cancelled) return
            el.append(layer)
            view.divs = view.layer.textDivs
            view.shown = true
            for (const [name, mark] of Object.entries(this.#highlight)) if (mark?.page === n) this.#paint(name)
        } catch (error) {
            if (error?.name !== 'RenderingCancelledException' && error?.name !== 'AbortException') console.warn(error)
        }
    }

    // ---- input
    #listen() {
        const stage = this.#stage
        let frame
        stage.addEventListener('scroll', () => {
            if (!this.scrolling) return
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                if (!this.scrolling || !this.#doc) return
                this.#page = this.#pageAt(this.#at + this.#length / 3)
                this.#within = Math.max(0, (this.#at - this.#offsets[this.#page]) / (this.#offsets[this.#page + 1] - this.#offsets[this.#page]))
                this.#fillColumn()
                this.#report()
            })
        }, { passive: true })
        stage.addEventListener('click', e => {
            if (!getSelection().isCollapsed || Date.now() - this.#lastTurn < 350) return
            const box = this.container.getBoundingClientRect()
            this.#emit('tap', { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height })
        })
        stage.addEventListener('wheel', e => {
            if (e.ctrlKey) {
                e.preventDefault()
                this.zoomBy(Math.exp(-e.deltaY / 300), e.clientX, e.clientY)
            } else if (!this.scrolling && this.#zoom <= 1.01) this.#emit('wheel', e)
            else if (this.scrolling && this.#sideways && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                // an ordinary wheel only knows up and down
                e.preventDefault()
                this.roll(e.deltaY * this.#way, 0)
            }
        }, { passive: false })
        // the mouse pulls pages as a finger does; a page larger than the window is moved about
        const loose = () => this.scrolling || this.#zoom > 1.01
        watchPull(document, stage, {
            start: () => { this.halt() },
            move: (dx, dy) => { if (loose()) { stage.scrollLeft -= dx; stage.scrollTop -= dy } },
            end: ({ x, y, vx, vy }) => {
                this.#lastTurn = Date.now()
                if (loose()) return this.roll(-vx * 260, -vy * 260)
                if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y)) this.#emit('turn', x < 0 ? 'right' : 'left')
            },
        })
        // two fingers zoom, one finger turns the page
        let touch = null
        const distance = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        stage.addEventListener('touchstart', e => {
            if (e.touches.length === 2) {
                const [a, b] = e.touches
                touch = { pinch: distance(e.touches), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, factor: 1 }
            } else touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
        }, { passive: true })
        stage.addEventListener('touchmove', e => {
            if (!touch?.pinch || e.touches.length !== 2) return
            e.preventDefault()
            touch.factor = Math.max(1 / this.#zoom, Math.min(5 / this.#zoom, distance(e.touches) / touch.pinch))
            const child = stage.firstElementChild, box = child.getBoundingClientRect()
            touch.origin ??= `${touch.x - box.left}px ${touch.y - box.top}px`
            child.style.transformOrigin = touch.origin
            child.style.transform = `scale(${touch.factor})`
        }, { passive: false })
        stage.addEventListener('touchend', e => {
            if (touch?.pinch) {
                if (e.touches.length) return
                const { factor, x, y } = touch
                touch = null
                this.#lastTurn = Date.now()
                stage.firstElementChild.style.transform = ''
                if (Math.abs(factor - 1) > 0.02) this.zoomBy(factor, x, y)
                return
            }
            if (!touch?.t || this.scrolling || this.#zoom > 1.01) return
            const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && getSelection().isCollapsed) {
                this.#lastTurn = Date.now()
                this.#emit('turn', dx < 0 ? 'right' : 'left')
            }
        }, { passive: true })
        stage.addEventListener('dblclick', e => {
            if (e.target.closest('.textLayer span') && !matchMedia('(pointer: coarse)').matches) return
            this.zoomBy(this.#zoom > 1.01 ? 1 / this.#zoom : 2, e.clientX, e.clientY)
        })
        document.addEventListener('selectionchange', this.#selection)
        document.addEventListener('pointerup', this.#released)
    }
    #selection = () => {
        const selection = getSelection()
        const inside = selection.rangeCount && this.#stage?.contains(selection.anchorNode)
        this.selection = inside && !selection.isCollapsed ? { text: plain(selection.toString().trim()) } : null
        if (!this.selection) this.#emit('selection', null)
    }
    #released = () => setTimeout(() => {
        if (!this.selection?.text) return
        const { left, top, right, bottom } = getSelection().getRangeAt(0).getBoundingClientRect()
        this.#emit('selection', { ...this.selection, rect: { left, top, right, bottom } })
    }, 10)
    get zoom() { return this.#zoom }
    zoomBy(factor, x, y) {
        const next = Math.max(1, Math.min(5, this.#zoom * factor))
        if (Math.abs(next - this.#zoom) < 0.005) return
        const stage = this.#stage, box = stage.getBoundingClientRect()
        const cx = (x ?? box.left + box.width / 2) - box.left, cy = (y ?? box.top + box.height / 2) - box.top
        const ratio = next / this.#zoom
        const left = (stage.scrollLeft + cx) * ratio - cx, top = (stage.scrollTop + cy) * ratio - cy
        this.#zoom = next
        this.layout()
        if (!(this.scrolling && this.#sideways && this.rtl)) stage.scrollLeft = left
        stage.scrollTop = top
        this.#emit('zoom', next)
    }

    // ---- moving around
    #report() {
        const n = this.#page
        const shown = this.scrolling ? [n] : this.#spreadOf(n)
        const last = shown.at(-1)
        const entry = this.toc.findLast?.(item => item.page <= last) ?? null
        this.location = {
            fraction: this.pages > 1 ? (last === this.pages ? 1 : (n - 1) / (this.pages - 1)) : 1,
            at: 'p' + n, label: entry?.label ?? '', tocTarget: entry?.target,
            page: n, pageLabel: shown.join('–'), pages: this.pages, wholeBook: true,
        }
        this.#emit('relocate', this.location)
    }
    goToPage(n) {
        n = Math.max(1, Math.min(this.pages, n))
        this.#within = 0
        if (this.scrolling) {
            this.#page = n
            this.#at = this.#offsets[n]
            this.#fillColumn()
            this.#report()
            return
        }
        const same = this.#spreadOf(n)[0] === this.#spread?.[0]
        this.#page = n
        if (!same) { this.layout(); this.#stage.scrollTop = 0 } else this.#report()
    }
    goTo(target) { return this.goToPage(Number(String(target).slice(1))) }
    goToFraction(f) { return this.goToPage(Math.round(f * (this.pages - 1)) + 1) }
    next() {
        if (this.scrolling) return this.#stage.scrollBy({ [this.#sideways ? 'left' : 'top']: this.#length * 0.9 * this.#way, behavior: 'smooth' })
        const last = this.#spreadOf(this.#page).at(-1)
        if (last < this.pages) this.goToPage(last + 1)
    }
    prev() {
        if (this.scrolling) return this.#stage.scrollBy({ [this.#sideways ? 'left' : 'top']: this.#length * -0.9 * this.#way, behavior: 'smooth' })
        const [first] = this.#spreadOf(this.#page)
        if (first > 1) this.goToPage(first - 1)
    }
    #rolling = null
    /** Moves smoothly by pixels. */
    roll(dx, dy) {
        if (this.#rolling) { this.#rolling.x += dx; this.#rolling.y += dy; return }
        const rolling = this.#rolling = { x: dx, y: dy }
        const step = () => {
            if (this.#rolling !== rolling || !this.#stage) return
            const part = v => Math.abs(v) < 2 ? v : v * .24, x = part(rolling.x), y = part(rolling.y)
            rolling.x -= x
            rolling.y -= y
            this.#stage.scrollLeft += x
            this.#stage.scrollTop += y
            if (rolling.x || rolling.y) requestAnimationFrame(step)
            else this.#rolling = null
        }
        requestAnimationFrame(step)
    }
    halt() { this.#rolling = null }
    goLeft() { return this.rtl ? this.next() : this.prev() }
    goRight() { return this.rtl ? this.prev() : this.next() }
    isShown(at) { return (this.scrolling ? [this.#page] : this.#spreadOf(this.#page)).includes(Number(String(at).slice(1))) }
    excerpt() { return '' }

    // ---- translation: the paragraphs of the pages on screen
    get #shownPages() { return this.scrolling ? [this.#page] : this.#spreadOf(this.#page) }
    async #paragraphs(n) {
        const { items } = await (await this.#doc.getPage(n)).getTextContent()
        return paragraphsOf(items).map(plain)
    }
    async sampleText() {
        let text = ''
        for (let i = 0; i < 8 && text.length < 600; i++) {
            if (!this.#doc) return text
            const n = (this.#page - 1 + i) % this.pages + 1
            text += (await this.#text(n)).text + ' '
            if (i + 1 >= this.pages) break
        }
        this.language = detectLanguage(text)
        return text
    }
    async pageParagraphs() { return Promise.all(this.#shownPages.map(async n => ({ n, paragraphs: await this.#paragraphs(n) }))) }
    /** The next page is translated while this one is being read. */
    async translatePages(translation, isCancelled) {
        const n = this.#doc ? this.#shownPages.at(-1) + 1 : 0
        if (!n || n > this.pages) return
        const list = await this.#paragraphs(n)
        for (let i = 0; i < list.length && !isCancelled(); i += 3) await translation.run(list.slice(i, i + 3))
    }

    // ---- text: search and reading aloud
    async #text(n) {
        if (!this.#texts.has(n)) {
            const { items } = await (await this.#doc.getPage(n)).getTextContent()
            let text = ''
            const parts = []
            items.filter(item => item.str !== undefined).forEach((item, index) => {
                parts.push({ index, start: text.length, length: item.str.length })
                text += item.str
                // Latin words need the space that the line break stood for
                if (item.hasEOL && /[A-Za-z0-9,.;:]$/.test(item.str)) text += ' '
            })
            this.#texts.set(n, { text: plain(text), parts })
            if (this.#texts.size > 60) this.#texts.delete(this.#texts.keys().next().value)
        }
        return this.#texts.get(n)
    }
    async * find(query) {
        let empty = 0
        for (let n = 1; n <= this.pages && this.#doc; n++) {
            const { text } = await this.#text(n)
            if (text.trim().length < 12) empty++
            this.isScan = empty > this.pages / 2
            const found = findInText(text, query).map(hit => ({ ...hit, at: `p${n}`, hit: { page: n, start: hit.start, end: hit.end } }))
            yield { done: n / this.pages, page: n, label: '', found }
        }
    }
    async showFound(at, hit) {
        this.goTo(at)
        this.#highlight['rx-found'] = hit
        this.#paint('rx-found')
    }
    clearFound() { this.#clear('rx-found') }
    #clear(name) { this.#highlight[name] = null; globalThis.CSS?.highlights?.delete(name) }
    async #paint(name) {
        const mark = this.#highlight[name]
        const view = mark && this.#views.get(mark.page)
        if (!view?.shown || !CSS.highlights) return
        const { parts } = await this.#text(mark.page)
        const ranges = []
        for (const { index, start, length } of parts) {
            const from = Math.max(0, mark.start - start), to = Math.min(length, mark.end - start)
            const node = view.divs[index]?.firstChild
            if (to <= from || !node) continue
            const range = document.createRange()
            range.setStart(node, Math.min(from, node.length))
            range.setEnd(node, Math.min(to, node.length))
            ranges.push(range)
        }
        if (this.#highlight[name] === mark) CSS.highlights.set(name, new Highlight(...ranges))
    }
    async #sentences(n) {
        const { text } = await this.#text(n)
        return splitSentences(text, /[\u4e00-\u9fff]/.test(text) ? 'zh' : 'en').map(s => ({ ...s, text: text.slice(s.start, s.end) }))
    }
    async speechItems(s) { return (await this.#sentences(s + 1)).map(({ text }, i) => ({ s, i, t: text })) }
    speechStart() { return { s: this.#page - 1, i: 0 } }
    async showSpeech({ s, i }) {
        const n = s + 1
        if (!(this.scrolling ? [this.#page] : this.#spreadOf(this.#page)).includes(n)) this.goToPage(n)
        const sentence = (await this.#sentences(n))[i]
        if (!sentence) return
        this.#highlight['rx-speech'] = { page: n, ...sentence }
        this.#paint('rx-speech')
    }
    clearSpeech() { this.#clear('rx-speech') }

    destroy() {
        document.removeEventListener('selectionchange', this.#selection)
        document.removeEventListener('pointerup', this.#released)
        this.clearFound()
        this.clearSpeech()
        for (const view of this.#views.values()) view.cancel?.()
        clearTimeout(this.#ahead)
        this.#doc = null
        this.#close?.()
        this.#stage?.remove()
    }
}
