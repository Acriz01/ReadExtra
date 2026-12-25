// Comics as one long strip: all pages below each other, or side by side. It is
// moved by wheel, mouse and finger. Pages are loaded shortly before they are
// seen and let go some time later, so a thick volume needs little memory.
// Used by the viewer in the place of foliate's own renderer for fixed pages.
import { getViewport } from '../../vendor/foliate-js/fixed-layout.js'

const WIDEST = 1000 // a page across a whole desktop screen would be too large to read
const AHEAD = 2.5, BEHIND = 1.5, KEEP = 6 // in windows

export class ComicStrip extends HTMLElement {
    #root = this.attachShadow({ mode: 'closed' })
    #box = document.createElement('div')
    #pages = []
    #offsets = [0]
    #across = 0
    #zoom = 1
    #anchor = { i: 0, within: 0 }
    #frame = 0
    #rolling = null
    #observer = new ResizeObserver(() => this.#place())
    /** How far down its page the next goTo() lands, from 0 to 1. */
    landing = 0
    constructor() {
        super()
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(`
        :host { display: block; width: 100%; height: 100%; overflow: auto; overscroll-behavior: contain; overflow-anchor: none; }
        div { box-sizing: border-box; }
        .strip { position: relative; margin: 0 auto; }
        .page { position: absolute; overflow: hidden; }
        iframe { border: 0; display: block; transform-origin: 0 0; }`)
        this.#root.adoptedStyleSheets = [sheet]
        this.#box.className = 'strip'
        this.#root.append(this.#box)
        this.addEventListener('scroll', () => {
            cancelAnimationFrame(this.#frame)
            this.#frame = requestAnimationFrame(() => this.#moved('scroll'))
        }, { passive: true })
    }
    open(book) {
        this.book = book
        this.rtl = book.dir === 'rtl'
        this.sideways = book.strip === 'x'
        // the scroll bar and the place are counted from the side where reading begins
        this.style.direction = this.backwards ? 'rtl' : 'ltr'
        this.#pages = book.sections.map((section, index) => ({ section, index })).filter(({ section }) => section.linear !== 'no')
        this.#observer.observe(this)
    }
    get axis() { return this.sideways ? 'x' : 'y' }
    /** True when going on in the book means going to the left. */
    get backwards() { return this.sideways && this.rtl }
    get #at() { return this.sideways ? Math.abs(this.scrollLeft) : this.scrollTop }
    set #at(value) { this.sideways ? this.scrollLeft = this.backwards ? -value : value : this.scrollTop = value }
    get #window() { return this.sideways ? this.clientWidth : this.clientHeight }
    get atStart() { return this.#at < 2 }
    get atEnd() { return this.#at + this.#window > this.#offsets.at(-1) - 2 }

    // ---- where the pages stand
    /** Width by height of a page; those not seen yet are taken to be like the others. */
    #ratio(page) { return page.ratio ?? this.#usual }
    #usual = 0.7
    #place() {
        const { clientWidth, clientHeight } = this
        if (!clientWidth || !clientHeight || !this.#pages.length) return
        this.#across = Math.floor((this.sideways ? Math.min(clientHeight, clientWidth / this.#usual) : Math.min(clientWidth, WIDEST)) * this.#zoom)
        let end = 0
        this.#offsets = this.#pages.map(page => {
            const at = end
            end += page.length = Math.max(20, Math.round(this.sideways ? this.#across * this.#ratio(page) : this.#across / this.#ratio(page)))
            return at
        })
        this.#offsets.push(end)
        Object.assign(this.#box.style, this.sideways
            ? { width: end + 'px', height: this.#across + 'px', top: Math.max(0, (clientHeight - this.#across) / 2) + 'px' }
            : { width: this.#across + 'px', height: end + 'px', top: '0' })
        for (const [i, page] of this.#pages.entries()) if (page.el) this.#fit(page, i)
        const { i, within } = this.#anchor
        this.#at = this.#offsets[i] + within * this.#pages[i].length
        this.#fill()
    }
    #fit(page, i) {
        const { el, frame, size, length } = page
        const scale = this.#across / (this.sideways ? size?.height : size?.width) || 1
        Object.assign(el.style, this.sideways
            ? { width: length + 'px', height: this.#across + 'px', top: '0', [this.backwards ? 'right' : 'left']: this.#offsets[i] + 'px' }
            : { width: this.#across + 'px', height: length + 'px', left: '0', top: this.#offsets[i] + 'px' })
        if (size) Object.assign(frame.style, { width: size.width + 'px', height: size.height + 'px', transform: `scale(${scale})` })
    }
    #pageAt(place) {
        let a = 0, b = this.#pages.length - 1
        while (a < b) {
            const mid = Math.ceil((a + b) / 2)
            if (this.#offsets[mid] <= place) a = mid
            else b = mid - 1
        }
        return a
    }

    // ---- loading what is near
    #fill() {
        const at = this.#at, size = this.#window
        const now = this.#pageAt(at + size / 3)
        const wanted = this.#pages.map((_, i) => i).filter(i => this.#offsets[i + 1] > at - size * BEHIND && this.#offsets[i] < at + size * AHEAD)
        for (const i of wanted.sort((a, b) => Math.abs(a - now) - Math.abs(b - now))) this.#load(i)
        for (const [i, page] of this.#pages.entries())
            if (page.el && (this.#offsets[i + 1] < at - size * KEEP || this.#offsets[i] > at + size * KEEP)) this.#drop(page)
    }
    #load(i) {
        const page = this.#pages[i]
        return page.ready ??= (async () => {
            const el = page.el = document.createElement('div')
            const frame = page.frame = document.createElement('iframe')
            el.className = 'page'
            el.dir = 'ltr'
            // events of the page need "allow-scripts" in WebKit, see fixed-layout.js
            frame.setAttribute('sandbox', 'allow-same-origin allow-scripts')
            frame.setAttribute('scrolling', 'no')
            el.append(frame)
            this.#fit(page, i)
            this.#box.append(el)
            const src = await page.section.load?.()
            if (page.el !== el || !src) return
            await new Promise(resolve => { frame.addEventListener('load', resolve, { once: true }); frame.src = src })
            const doc = frame.contentDocument
            if (page.el !== el || !doc) return
            this.dispatchEvent(new CustomEvent('load', { detail: { doc, index: page.index } }))
            const { width, height } = getViewport(doc, this.book.rendition?.viewport)
            page.size = { width: parseFloat(width) || 1000, height: parseFloat(height) || 1430 }
            const ratio = page.size.width / page.size.height
            if (page.ratio !== ratio) {
                page.ratio = ratio
                const known = this.#pages.map(p => p.ratio).filter(Boolean).sort((a, b) => a - b)
                this.#usual = known[known.length >> 1]
                this.#place()
            } else this.#fit(page, i)
        })().catch(e => console.warn(e))
    }
    #drop(page) {
        page.el.remove()
        page.el = page.frame = page.ready = page.size = null
        page.section.unload?.()
    }
    getContents() { return this.#pages.filter(page => page.size && page.frame).map(({ frame, index }) => ({ doc: frame.contentDocument, index })) }

    // ---- the place
    #moved(reason) {
        if (!this.#pages.length || !this.#across) return
        const at = this.#at, i = this.#pageAt(at + 1)
        this.#anchor = { i, within: (at - this.#offsets[i]) / this.#pages[i].length }
        this.#fill()
        this.#report(reason)
    }
    /** The page that is being read; the last one when there is nothing left to scroll. */
    get #current() { return this.atEnd ? this.#pages.length - 1 : this.#pageAt(this.#at + this.#window / 3) }
    get index() { return this.#pages[this.#current]?.index ?? 0 }
    /** The page at the edge where the window begins, and how much of it has gone by, from 0 to 1. */
    get edge() { return { index: this.#pages[this.#anchor.i]?.index ?? 0, within: this.#anchor.within } }
    get shown() { return [this.index] }
    /** All pages of which something can be seen. */
    get visible() {
        const at = this.#at
        return this.#pages.filter((_, i) => this.#offsets[i + 1] > at + 2 && this.#offsets[i] < at + this.#window - 2).map(page => page.index)
    }
    #report(reason) { this.dispatchEvent(new CustomEvent('relocate', { detail: { reason, range: null, index: this.index, fraction: 0, size: 1 } })) }
    async goTo(target) {
        const resolved = await target
        const i = this.#pages.findIndex(page => page.index >= (resolved?.index ?? 0))
        if (i < 0) return
        this.#started = true
        this.halt()
        this.#anchor = { i, within: this.landing }
        this.landing = 0
        this.#place()
        await this.#load(i)
        this.#report('page')
    }
    get zoom() { return this.#zoom }
    set zoom(value) { this.#zoom = Math.max(.4, Math.min(3, value)); this.#place() }

    // ---- moving; pixels are meant as on the screen
    pan(dx, dy) { this.scrollLeft += dx; this.scrollTop += dy }
    roll(dx, dy) {
        if (this.#rolling) { this.#rolling.x += dx; this.#rolling.y += dy; return }
        const rolling = this.#rolling = { x: dx, y: dy }
        const step = () => {
            if (this.#rolling !== rolling) return
            const part = v => Math.abs(v) < 2 ? v : v * .24, x = part(rolling.x), y = part(rolling.y)
            rolling.x -= x
            rolling.y -= y
            this.pan(x, y)
            if (rolling.x || rolling.y) requestAnimationFrame(step)
            else this.#rolling = null
        }
        requestAnimationFrame(step)
    }
    glide(vx, vy) { this.roll(vx * 260, vy * 260) }
    halt() { this.#rolling = null }
    #step(way) {
        const by = this.#window * .9 * way * (this.backwards ? -1 : 1)
        this.sideways ? this.roll(by, 0) : this.roll(0, by)
    }
    async next() { this.#started ? this.#step(1) : await this.goTo({ index: this.#pages[0]?.index ?? 0 }) }
    async prev() { this.#step(-1) }
    // the first "next" of the viewer means: show the book
    #started = false

    destroy() {
        cancelAnimationFrame(this.#frame)
        this.halt()
        this.#observer.disconnect()
        for (const page of this.#pages) if (page.el) this.#drop(page)
    }
}
customElements.define('rx-strip', ComicStrip)
