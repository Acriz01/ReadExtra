// Cuts a document into sentences, remembering where in the page each one is.
// Used for reading aloud and for searching, so both see the text the same way.
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'dfn', 'em', 'font', 'i', 'kbd', 'mark',
    'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'tt', 'u', 'var', 'ruby', 'rb', 'ins', 'del'])
const SKIP = new Set(['script', 'style', 'rt', 'rp', 'template', 'head', 'title', 'svg', 'math', 'nav', 'rx-tr'])

/** Text blocks: { text, parts: [{ node, start }] } */
export const collectBlocks = doc => {
    const blocks = []
    let block = { text: '', parts: [] }
    const flush = () => {
        if (block.text.trim()) blocks.push(block)
        block = { text: '', parts: [] }
    }
    const visit = node => {
        for (let child = node.firstChild; child; child = child.nextSibling) {
            if (child.nodeType === 3 || child.nodeType === 4) {
                if (!child.nodeValue) continue
                block.parts.push({ node: child, start: block.text.length })
                block.text += child.nodeValue
            } else if (child.nodeType === 1) {
                const name = child.localName
                if (SKIP.has(name) || child.hidden) continue
                if (name === 'br') { flush(); continue }
                const inline = INLINE.has(name)
                if (!inline) flush()
                visit(child)
                if (!inline) flush()
            }
        }
    }
    visit(doc.body ?? doc.documentElement)
    flush()
    return blocks
}

export const rangeIn = (doc, { parts }, start, end) => {
    const at = (offset, preferEnd) => {
        let part = parts[0]
        for (const next of parts) {
            if (preferEnd ? next.start >= offset : next.start > offset) break
            part = next
        }
        return [part.node, Math.min(offset - part.start, part.node.nodeValue.length)]
    }
    const range = doc.createRange()
    range.setStart(...at(start, false))
    range.setEnd(...at(end, true))
    return range
}

const segmenters = {}
const segmenter = lang => {
    try { return segmenters[lang] ??= new Intl.Segmenter(lang || 'zh', { granularity: 'sentence' }) }
    catch { return segmenters.zh ??= new Intl.Segmenter('zh', { granularity: 'sentence' }) }
}
const SPEAKABLE = /[\p{L}\p{N}]/u
const LONGEST = 160

/** Split text into pieces short enough to follow along: [{ start, end }] */
export const splitSentences = (text, lang) => {
    const out = []
    const push = (start, end) => {
        while (start < end && /\s/.test(text[start])) start++
        while (end > start && /\s/.test(text[end - 1])) end--
        if (end > start && SPEAKABLE.test(text.slice(start, end))) out.push({ start, end })
    }
    for (const { segment, index } of segmenter(lang).segment(text)) {
        const end = index + segment.length
        let start = index
        // very long sentences are cut at a comma
        while (end - start > LONGEST) {
            const slice = text.slice(start, start + LONGEST)
            const comma = Math.max(...[...'，；、：,;:'].map(c => slice.lastIndexOf(c)))
            const cut = start + (comma > 30 ? comma + 1 : LONGEST)
            push(start, cut)
            start = cut
        }
        push(start, end)
    }
    return out
}

export const documentSentences = (doc, lang) => {
    const list = []
    for (const block of collectBlocks(doc))
        for (const { start, end } of splitSentences(block.text, lang))
            list.push({
                text: block.text.slice(start, end).replace(/\s+/g, ' '),
                range: () => rangeIn(doc, block, start, end),
            })
    return list
}
