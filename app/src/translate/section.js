// Puts translations into the chapter on screen, starting where the reader is.
//  both: the translation follows each paragraph in an element of its own
//  only: the text of the paragraph itself is replaced, so that everything else
//        (page turning, reading aloud, selecting) works as if the book had
//        been written in that language
import { collectBlocks } from '../book/sentences.js'
import { needsNoTranslation } from './languages.js'

const BATCH = [2, 3, 5, 8], WORDS = 260
// a few pages ahead are enough; the rest would only cost battery, or money with some services
const AHEAD = 1800
const size = text => (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0) / 1.6 + (text.match(/\s+/g)?.length ?? 0)
const NOTE = /^[\s[(（【]*[\d*†‡§]{1,4}[\])）】]*\s*$/

/** Paragraphs of a document that are worth translating. */
export const translatable = (doc, from, to) => collectBlocks(doc).filter(({ text, parts }) =>
    !needsNoTranslation(text, from, to) && !parts[0].node.parentElement?.closest('pre, code'))

const inlineTop = (node, doc) => {
    const view = doc.defaultView
    while (node.parentElement && node.parentElement !== doc.body) {
        const display = view ? view.getComputedStyle(node.parentElement).display : 'block'
        if (!/^(inline|contents|ruby)/.test(display) || display === 'inline-block') break
        node = node.parentElement
    }
    return node
}
const insertAfter = ({ parts }, text, doc, to) => {
    const el = doc.createElementNS('http://www.w3.org/1999/xhtml', 'rx-tr')
    el.setAttribute('lang', to)
    el.setAttribute('dir', 'auto')
    el.textContent = text
    inlineTop(parts.at(-1).node, doc).after(el)
}
const replace = ({ parts }, text) => {
    // numbers that lead to footnotes stay where they are
    const rest = parts.filter(({ node }) => !(NOTE.test(node.nodeValue) && node.parentElement?.closest('a, sup')))
    const holder = parts[0].node.parentElement?.closest('p, li, div, h1, h2, h3, h4, h5, h6, td, dd, dt, blockquote')
    const longest = list => list.reduce((best, part) => !best || part.node.nodeValue.length > best.node.nodeValue.length ? part : best, null)
    // the words go where most of the text was, not into a drop cap or an italic phrase
    const own = rest.filter(({ node }) => node.parentElement === holder && node.nodeValue.trim().length > 1)
    const place = longest(own.length ? own : rest) ?? parts[0]
    for (const { node } of rest) {
        const ruby = node.parentElement?.closest('ruby')
        if (ruby) for (const reading of ruby.querySelectorAll('rt, rp')) reading.textContent = ''
        node.nodeValue = node === place.node ? text : ''
    }
    return place.node
}

export class SectionTranslation {
    #blocks
    #stopped = false
    #running = false
    #step = 0
    /** options: { doc, mode, translation, visible(), calm(), onState(state, error) } */
    constructor(options) {
        Object.assign(this, options)
        const { from, to } = this.translation
        this.#blocks = translatable(this.doc, from, to)
        // paragraphs translated earlier are there before the page is laid out
        this.applyKept()
    }
    applyKept() {
        for (const block of this.#blocks) {
            const text = !block.done && this.translation.get(block.text)
            if (text !== undefined && text !== false) this.#apply(block, text)
        }
    }
    #apply(block, text) {
        if (block.done) return
        block.done = true
        if (!text || text === block.text.trim()) return
        if (this.mode === 'only') block.holder = replace(block, text)
        else insertAfter(block, text, this.doc, this.translation.to)
    }
    get finished() { return this.#blocks.every(block => block.done) }
    /** The next paragraphs, from the first one on screen onward. */
    #next() {
        const range = this.visible()
        let first = 0
        if (range) {
            first = this.#blocks.findIndex(({ parts }) => {
                const { node } = parts.at(-1)
                try { return range.comparePoint(node, node.nodeValue.length) >= 0 } catch { return false }
            })
            if (first < 0) first = this.#blocks.length
        }
        const batch = []
        let words = 0, distance = 0
        for (let i = first; i < this.#blocks.length && batch.length < BATCH[Math.min(this.#step, BATCH.length - 1)]; i++) {
            const block = this.#blocks[i], length = size(block.text)
            distance += length
            if (block.done) continue
            if (distance - length > AHEAD) return batch
            words += length
            if (batch.length && words > WORDS) break
            batch.push(block)
        }
        // nothing left until the end of the chapter
        this.atEnd = !batch.length
        return batch
    }
    async run() {
        if (this.#running || this.#stopped) return
        this.#running = true
        try {
            for (let batch = this.#next(); batch.length && !this.#stopped; batch = this.#next()) {
                this.onState('busy')
                const texts = await this.translation.run(batch.map(block => block.text))
                if (this.#stopped) return
                await this.calm()
                if (this.#stopped) return
                const place = this.mode === 'only' && this.#placeIn(batch)
                batch.forEach((block, i) => this.#apply(block, texts[i]))
                this.onApplied?.(place && this.#rangeAt(place))
                this.#step++
            }
            if (!this.#stopped) this.onState('idle')
        } catch (error) {
            if (!this.#stopped && error.code !== 'stopped') this.onState('error', error)
        } finally { this.#running = false }
    }
    // The page may begin in the middle of a paragraph whose words are about to
    // be exchanged; it should then begin just as far into the new words.
    #placeIn(batch) {
        const { startContainer: node, startOffset } = this.visible() ?? {}
        for (const block of batch) {
            const part = block.parts.find(part => part.node === node)
            if (part) return { block, far: (part.start + startOffset) / block.text.length }
        }
        return null
    }
    #rangeAt({ block, far }) {
        if (!block.holder) return null
        const range = this.doc.createRange()
        range.setStart(block.holder, Math.min(block.holder.length, Math.round(far * block.holder.length)))
        return range
    }
    /** For reading aloud: the whole chapter, not only from here on. */
    async all() {
        while (!this.#stopped && !this.finished) {
            const batch = this.#blocks.filter(block => !block.done).slice(0, 8)
            const texts = await this.translation.run(batch.map(block => block.text))
            batch.forEach((block, i) => this.#apply(block, texts[i]))
        }
        this.onApplied?.()
    }
    stop() { this.#stopped = true }
}

/** Translates a chapter that is not on screen: into the file, and into `doc` when the text itself is wanted. */
export const translateDocument = async (doc, translation, { apply, isCancelled = () => false, limit = Infinity } = {}) => {
    const blocks = translatable(doc, translation.from, translation.to).slice(0, limit)
    for (let i = 0; i < blocks.length && !isCancelled(); i += 8) {
        const batch = blocks.slice(i, i + 8)
        const texts = await translation.run(batch.map(block => block.text))
        if (apply) batch.forEach((block, k) => { if (texts[k]) replace(block, texts[k]) })
    }
}
