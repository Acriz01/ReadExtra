// A PDF only knows where each scrap of text stands. This puts the scraps back
// together: first lines, then paragraphs, including words cut by a hyphen.
const CJK = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/
const END = /[.!?。！？:：;；”"」』)）…]\s*$/

const linesOf = items => {
    const lines = []
    let line = null, broken = true
    for (const { str, transform, width, height, hasEOL } of items) {
        if (str === undefined) continue
        const [, , , size, x, y] = transform
        const h = Math.abs(size) || height || 10
        if (str.trim()) {
            if (!line || broken || Math.abs(y - line.y) > line.h * 0.6) {
                line = { text: '', x, right: x, y, h }
                lines.push(line)
            }
            const gap = x - line.right
            if (line.text && gap > h * 0.22 && !/\s$/.test(line.text) && !(CJK.test(line.text.at(-1)) && CJK.test(str[0]))) line.text += ' '
            line.text += str
            line.right = Math.max(line.right, x + width)
            line.x = Math.min(line.x, x)
            line.h = Math.max(line.h, h)
            broken = false
        } else if (line && str && !/\s$/.test(line.text)) line.text += ' '
        if (hasEOL) broken = true
    }
    return lines
}
const join = (a, b) => {
    if (/[A-Za-zÀ-ɏ]-$/.test(a) && /^[a-zß-ɏ]/.test(b)) return a.slice(0, -1) + b
    if (/\u00ad$/.test(a)) return a.slice(0, -1) + b
    return CJK.test(a.at(-1)) && CJK.test(b[0]) ? a + b : a + ' ' + b
}
const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

/** The paragraphs of one page, given the items of PDF.js getTextContent(). */
export const paragraphsOf = items => {
    const lines = linesOf(items).filter(({ text }) => text.trim() && !/^[\s\-–—]*(\d{1,4}|[ivxlc]{1,6})[\s\-–—]*$/i.test(text))
    const gaps = lines.slice(1).map((line, i) => lines[i].y - line.y).filter((gap, i) => gap > 0 && gap < lines[i].h * 4)
    const usual = middle(gaps) || 14
    const out = []
    let last = null
    for (const line of lines) {
        const text = line.text.trim()
        let fresh = !last
        if (last) {
            const gap = last.y - line.y, ended = END.test(last.text)
            const wide = lines.filter(other => Math.abs(other.x - last.x) < last.h * 2).reduce((max, other) => Math.max(max, other.right), 0)
            if (Math.abs(line.h - last.h) > last.h * 0.18) fresh = true // a heading
            else if (gap < -last.h || gap > last.h * 6) fresh = ended // the next column goes on with the sentence
            else if (gap > Math.max(usual * 1.45, line.h * 1.5)) fresh = true
            else if (line.x - last.x > last.h * 0.8 && line.x - last.x < last.h * 5 && ended) fresh = true // indented
            else if (ended && last.right < wide - last.h * 3) fresh = true // the line before stopped early
        }
        if (fresh) out.push(text)
        else out[out.length - 1] = join(out.at(-1), text)
        last = line
    }
    return out
}
