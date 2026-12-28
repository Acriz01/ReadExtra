// Shows a chapter whose lines run downwards with lines that run across.
//
// The books say their distances for the page as it was set: what stood above a line
// of text now stands to its left, and what was to its right now stands above it.

/** For every side, the one that takes its place. */
const TURNED = {
    'vertical-rl': { top: 'left', bottom: 'right', right: 'top', left: 'bottom' },
    'vertical-lr': { top: 'left', bottom: 'right', left: 'top', right: 'bottom' },
}
const EDGES = ['margin-?', 'padding-?', 'border-?-width', 'border-?-style', 'border-?-color']
const SIZES = [['width', 'height'], ['min-width', 'min-height'], ['max-width', 'max-height']]
const REPLACED = 'img, svg, image, video, canvas, iframe, object'

/** Forms of punctuation made for lines that run downwards; one letter stays one letter, so that places in the text remain right. */
const FORMS = new Map(Object.entries({
    '︐': '，', '︑': '、', '︒': '。', '︓': '：', '︔': '；', '︕': '！', '︖': '？', '︗': '〖', '︘': '〗', '︙': '…',
    '︰': '‥', '︱': '—', '︲': '–', '︳': '＿', '︴': '﹏', '︵': '（', '︶': '）', '︷': '｛', '︸': '｝', '︹': '〔', '︺': '〕',
    '︻': '【', '︼': '】', '︽': '《', '︾': '》', '︿': '〈', '﹀': '〉', '﹁': '「', '﹂': '」', '﹃': '『', '﹄': '』', '﹇': '［', '﹈': '］',
}))
const FORM = new RegExp(`[${[...FORMS.keys()].join('')}]`, 'g')
export const plainPunctuation = text => text.replace(FORM, form => FORMS.get(form))

const swap = (style, pairs) => {
    const kept = pairs.map(([from, to]) => [to, style.getPropertyValue(from), style.getPropertyPriority(from)])
    if (!kept.some(([, value]) => value)) return
    for (const [from] of pairs) style.removeProperty(from)
    for (const [to, value, priority] of kept) if (value) style.setProperty(to, value, priority)
}
const turn = (style, sides, sized) => {
    for (const edge of EDGES) swap(style, Object.entries(sides).map(([from, to]) => [edge.replace('?', from), edge.replace('?', to)]))
    if (sized) for (const [a, b] of SIZES) swap(style, [[a, b], [b, a]])
}
const turnRules = (rules, sides, doc) => {
    for (const rule of rules) {
        if (rule.selectorText && rule.style) {
            // pictures keep their width and their height
            let pictures = true
            try { pictures = [...doc.querySelectorAll(rule.selectorText)].some(el => el.matches(REPLACED)) } catch { /* a selector for something that is not in the page */ }
            turn(rule.style, sides, !pictures)
        }
        if (rule.styleSheet) { try { turnRules(rule.styleSheet.cssRules, sides, doc) } catch { /* it was not found */ } }
        if (rule.cssRules?.length && !/keyframes/i.test(rule.constructor.name)) turnRules(rule.cssRules, sides, doc)
    }
}

export const layAcross = (doc, writingMode) => {
    const sides = TURNED[writingMode] ?? TURNED['vertical-rl']
    for (const sheet of doc.styleSheets) {
        // the reader's own are written for either
        if (sheet.ownerNode?.dataset?.rx !== undefined) continue
        try { turnRules(sheet.cssRules, sides, doc) } catch (error) { console.warn('a style sheet stays as it is:', error.message) }
    }
    for (const el of doc.querySelectorAll('[style]')) turn(el.style, sides, !el.matches(REPLACED))
    const style = doc.createElement('style')
    style.dataset.rx = ''
    style.textContent = 'html, body, body * { writing-mode: horizontal-tb !important; -webkit-text-combine: none !important; text-combine-upright: none !important; }'
    doc.head?.append(style)
    const walker = doc.createTreeWalker(doc.body, 4 /* SHOW_TEXT */)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const plain = plainPunctuation(node.nodeValue)
        if (plain !== node.nodeValue) node.nodeValue = plain
    }
}
