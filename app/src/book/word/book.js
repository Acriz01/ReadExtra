// What both kinds of Word file become: a book of chapters with a table of contents.
import { isHeadingLine } from '../txt.js'

export const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const LARGE = 40000, PAGE = 6000

const CSS = `
p{margin:0 0 .4em;min-height:1em;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{line-height:1.45;margin:1.1em 0 .7em;font-weight:700;text-indent:0;break-after:avoid;break-inside:avoid}
h1{font-size:1.5em}h2{font-size:1.28em}h3{font-size:1.12em}h4,h5,h6{font-size:1em}
.title{font-size:1.7em;text-align:center}
table{border-collapse:collapse;max-width:100%;margin:.6em 0 1em;font-size:.86em}
td,th{padding:.3em .5em;vertical-align:top;overflow-wrap:anywhere;text-indent:0}
table.lined>tbody>tr>td{border:1px solid currentColor}
td p{margin:0 0 .2em}
img{max-width:100%;height:auto}
.box{border:1px solid currentColor;padding:.5em .8em;margin:.6em 0}
.notes{margin-top:2em;padding-top:.8em;border-top:1px solid currentColor;font-size:.85em}
.no-picture{border:1px dashed currentColor;padding:0 .4em;opacity:.7}
sup,sub{line-height:1}
math{font-size:1.1em}math[display=block]{margin:.6em 0;overflow:auto hidden;padding-block:.15em}
.eq{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:.6em;text-indent:0}.eq>:last-child{text-align:end}
.contents a{color:inherit;text-decoration:none}
tr,table.whole{break-inside:avoid}
.no{display:inline-block;text-indent:0;white-space:pre}
`
const page = (blocks, notes, vertical) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${vertical ? 'html{writing-mode:vertical-rl}' : ''}${CSS}</style></head><body>${
    blocks.map(({ tag, inner, style = '', cls, id, starts }) => {
        if (!tag) return inner
        const all = style + (starts ? ';break-before:column' : '')
        return `<${tag}${id ? ` id="${id}"` : ''}${cls ? ` class="${cls}"` : ''}${all ? ` style="${esc(all)}"` : ''}>${inner || '<br>'}</${tag}>`
    }).join('\n')}${notes.length ? `<div class="notes">${notes.join('')}</div>` : ''}</body></html>`

/**
 * Blocks: { tag, inner, style, text, level, breaks, pictures, names, notes }; `level` is 1 to 9 for
 * headings, `breaks` starts a page, `names` are places that links lead to.
 */
export const makeWordBook = ({ blocks, title, author, vertical, notes = new Map(), loadPicture }) => {
    // one empty line is enough where people pressed Enter until the next page
    blocks = blocks.filter((block, i) => block.inner || !block.tag || i && blocks[i - 1].inner && blocks[i + 1])
    // an empty line that only starts a page would be an empty page
    const bare = block => block.tag !== undefined && !block.text?.trim() && !block.pictures?.length && !block.names?.length && !/<(img|math|a )/.test(block.inner)
    let starts = false
    blocks = blocks.filter((block, i) => {
        if (bare(block) && (block.breaks || starts || !i)) { starts ||= !!block.breaks; return false }
        if (starts) { block.breaks = true; starts = false }
        return true
    })
    while (blocks.length && bare(blocks.at(-1))) blocks.pop()
    if (!blocks.length) blocks.push({ tag: 'p', inner: '（這個檔案沒有文字）', text: '' })
    if (!blocks.some(block => block.level)) {
        const lines = blocks.filter(({ tag, text = '' }) => tag === 'p' && text.trim().length <= 60 && isHeadingLine(text.trim()))
        if (lines.length > 1) for (const line of lines) Object.assign(line, { level: 1, tag: 'h1', style: '' })
    }
    const top = Math.min(...blocks.map(block => block.level || 10))
    const chapters = []
    let current
    const begin = () => chapters.push(current = { blocks: [], size: 0 })
    begin()
    blocks.forEach((block, i) => {
        const size = block.text?.length ?? 0, { level } = block
        // a few lines between the start of the page and the heading (who wrote it, where) belong to the heading
        let from = 0
        if (level === top) {
            const { blocks } = current
            for (let k = blocks.length - 1, length = 0; k > 0 && !blocks[k].level && (length += blocks[k].text?.length ?? 0) <= 400; k--) if (blocks[k].breaks) { from = k; break }
        }
        const above = from ? current.blocks.splice(from) : []
        if (above.length) {
            const length = above.reduce((sum, { text = '' }) => sum + text.length, 0)
            current.size -= length
            begin()
            above[0].starts = false
            current.blocks.push(...above); current.size = length
            block.starts = false
        } else if (current.blocks.length && (level === top || current.size > PAGE && block.breaks || current.size > LARGE && (level || current.size > LARGE * 1.5))) begin()
        else block.starts = block.breaks && !!current.blocks.length
        if (level) block.id = `h${i}`
        current.blocks.push(block)
        current.size += size
    })
    // empty lines at the end of a chapter
    for (const { blocks } of chapters) while (blocks.length > 1 && bare(blocks.at(-1))) blocks.pop()
    const places = new Map(), toc = [], open = []
    chapters.forEach(({ blocks }, index) => {
        for (const { level, id, text, names = [] } of blocks) {
            for (const name of names) places.set(name, { index, id: 'b-' + name })
            if (!level || !text?.trim()) continue
            const entry = { label: text.trim().replace(/\s+/g, ' '), href: `${index}#${id}`, level, subitems: [] }
            while (open.length && open.at(-1).level >= level) open.pop()
            ;(open.at(-1)?.subitems ?? toc).push(entry)
            open.push(entry)
        }
    })
    if (!toc.length && chapters.length > 1) {
        const total = chapters.reduce((sum, { size }) => sum + size, 0) || 1
        let passed = 0
        chapters.forEach(({ blocks, size }, i) => {
            toc.push({ label: `${Math.round(passed / total * 100)}%　${(blocks.find(b => b.text?.trim())?.text ?? '').trim().slice(0, 18)}`, href: String(i) })
            passed += size
        })
    }
    const html = ({ blocks }) => page(blocks, blocks.flatMap(block => block.notes ?? []).map(id => notes.get(id)).filter(Boolean), vertical)
    const urls = new Map()
    const free = id => { for (const url of urls.get(id) ?? []) URL.revokeObjectURL(url); urls.delete(id) }
    const sections = chapters.map((chapter, id) => ({
        id: String(id), size: chapter.size * 3 + 1,
        load: async () => {
            if (urls.has(id)) return urls.get(id)[0]
            const made = [], pictures = new Map()
            for (const name of new Set(chapter.blocks.flatMap(block => block.pictures ?? []))) {
                const blob = await loadPicture?.(name).catch(() => null)
                if (blob) { const url = URL.createObjectURL(blob); made.push(url); pictures.set(name, url) }
            }
            const text = html(chapter).replace(/ data-picture="([^"]+)"/g, (_, name) => pictures.has(name) ? ` src="${pictures.get(name)}"` : '')
            const url = URL.createObjectURL(new Blob([text], { type: 'text/html' }))
            urls.set(id, [url, ...made])
            return url
        },
        unload: () => free(id),
        createDocument: () => new DOMParser().parseFromString(html(chapter), 'text/html'),
    }))
    const sample = blocks.slice(0, 200).map(block => block.text ?? '').join('')
    return {
        metadata: { title, author, language: /[\u3040-\u30ff]/.test(sample) ? 'ja' : /[\uac00-\ud7a3]/.test(sample) ? 'ko' : /[\u4e00-\u9fff]/.test(sample) ? 'zh' : 'en' },
        dir: vertical ? 'rtl' : undefined, sections, toc,
        resolveHref: href => {
            const place = href.startsWith('#') && places.get(href.slice(1)), [index, id] = place ? [place.index, place.id] : href.split('#')
            if (!sections[index]) return null
            return { index: Number(index), anchor: doc => id && doc.getElementById(id) || 0 }
        },
        splitTOCHref: href => href.split('#'),
        getTOCFragment: (doc, id) => id ? doc.getElementById(id) : doc.documentElement,
        isExternal: href => /^[a-z][\w+.-]*:/i.test(href),
        destroy: () => { for (const id of [...urls.keys()]) free(id) },
    }
}
