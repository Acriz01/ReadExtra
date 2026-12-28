// Plain text as a book: finds the chapters and hands each one to the reflow
// viewer as a small web page.
import { decodeText } from '../text/encoding.js'
import { parseFileName } from '../library/files.js'

const NUM = '[0-9０-９零〇○一二三四五六七八九十百千萬万兩两廿卅]'
const CHAPTER = new RegExp('^[\\s　]*(?:'
    + `(?:正文[\\s　]*)?第[\\s　]*${NUM}{1,9}[\\s　]*[章節节回卷部集話话篇幕折季](?![的是在了一有中])[^。！？]{0,40}[！？!?…]{0,3}`
    + `|[卷部][\\s　]*${NUM}{1,5}(?:[\\s　：:.、].{0,40})?`
    + `|(?:序章|序言|序幕|楔子|引子|引言|前言|自序|後記|后记|尾聲|尾声|終章|终章|番外|附錄|附录|後序|完本感言)(?:[\\s　：:0-9０-９一二三四五六七八九十（(].{0,40})?`
    + '|(?:chapter|part|book|prologue|epilogue)\\b[\\s.:]*[0-9ivxlc]{0,8}\\b.{0,60}'
    + ')[\\s　]*$', 'i')
const NUMBERED = /^[\s　]*(?:[0-9０-９]{1,4})[\s　]*[、.．：:][\s　]*\S.{0,30}$/
const SENTENCE_END = /[。！？!?…”’」』）)》】.;；：:~～—]$/

// "===第1章 燈塔===", "【第一章】", "☆ 楔子 ☆": the heading without its frame
const FRAME = '=＝*＊#＃~～☆★◆◇●○■□▲△▼▽•_\\-—─'
const FRAMED = new RegExp(`^[${FRAME}【〖\\[\\s　]+|[${FRAME}】〗\\]\\s　]+$`, 'g')
const bare = line => line.replace(FRAMED, '').replace(/^(第[^】\]〗]{1,12})[】\]〗]\s*/, '$1 ')
const isChapter = line => CHAPTER.test(line) || CHAPTER.test(bare(line))
/** For other kinds of file whose headings are only lines of text. */
export const isHeadingLine = isChapter
const numberOf = title => title.match(new RegExp(`^(?:正文\\s*)?第\\s*${NUM}{1,9}\\s*[章节節回]`))?.[0].replace(/\s/g, '')

const CHUNK = 8000

/** Books copied from web pages often keep bits of the page's code. */
const TAG = '/?(?:p|br|div|span|font|b|i|u|strong|em|a|img|h[1-6]|center|script|table|t[rdh]|li|ul|ol)\\b'
const withoutTags = text => {
    if (new RegExp(`(?:<|&lt;)${TAG}[^<>\\n]{0,80}(?:>|&gt;)`, 'i').test(text)) text = text
        .replace(new RegExp(`(?:<|&lt;)/?(?:p|br|div|h[1-6]|li|tr)\\b[^<>\\n]{0,200}?(?:>|&gt;)`, 'gi'), '\n')
        .replace(new RegExp(`(?:<|&lt;)${TAG}[^<>\\n]{0,400}?(?:>|&gt;)`, 'gi'), '')
        .replace(/&(lt|gt|quot|amp|#39);/g, (_, name) => ({ lt: '<', gt: '>', quot: '"', amp: '&', '#39': "'" })[name])
    return text.replace(/&nbsp;?/gi, ' ')
}

const escapeHTML = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))

/** Files wrapped at a fixed width need their lines joined back into paragraphs. */
const unwrap = lines => {
    const filled = lines.filter(line => line.trim())
    if (filled.length < 40 || filled.length === lines.length) return lines
    const open = filled.filter(line => !SENTENCE_END.test(line.trimEnd())).length / filled.length
    if (open < 0.5) return lines
    const lengths = filled.map(line => line.length).sort((a, b) => a - b)
    const longest = lengths[Math.floor(lengths.length * 0.98)]
    if (longest > 120) return lines
    const out = []
    let current = ''
    const flush = () => { if (current) out.push(current); current = '' }
    for (const line of lines) {
        const text = line.trim()
        if (!text) { flush(); out.push(''); continue }
        if (isChapter(text)) { flush(); out.push(text); continue }
        const latin = /[\x21-\x7e]$/.test(current) && /^[\x21-\x7e]/.test(text)
        current += (latin ? ' ' : '') + text
        // a short line ends its paragraph
        if (line.length < longest * 0.6 && SENTENCE_END.test(text)) flush()
    }
    flush()
    return out
}

export const splitChapters = text => {
    const lines = unwrap(withoutTags(text).replace(/\r\n?/g, '\n').replace(/\u0000/g, '').split('\n'))
    let isHeading = line => line.length <= 60 && isChapter(line)
    let count = lines.filter(isHeading).length
    if (count < 2) {
        const numbered = lines.filter(line => NUMBERED.test(line)).length
        if (numbered >= 5 && numbered < lines.length / 8) {
            isHeading = line => NUMBERED.test(line)
            count = numbered
        }
    }
    const chapters = []
    let current = { title: '', paragraphs: [], size: 0 }
    const push = () => {
        if (current.paragraphs.length || current.title) chapters.push(current)
    }
    for (const raw of lines) {
        const line = raw.replace(/^[\s　]+|[\s　]+$/g, '')
        if (!line) continue
        if (count && isHeading(line)) {
            const title = CHAPTER.test(bare(line)) ? bare(line) : line
            // some files repeat the heading as the first line of the chapter
            if (!current.paragraphs.length && current.title && (current.title === title || numberOf(title) && numberOf(title) === numberOf(current.title))) continue
            push()
            current = { title, paragraphs: [], size: title.length }
            continue
        }
        // without usable headings, or in a very long chapter, start a new page run
        if (current.size > (count ? CHUNK * 6 : CHUNK)) {
            push()
            current = { title: '', paragraphs: [], size: 0 }
        }
        current.paragraphs.push(line)
        current.size += line.length
    }
    push()
    // a first page that only says where the file was downloaded
    if (chapters.length > 2 && !chapters[0].title && chapters[0].size < 200 && chapters[0].paragraphs.every(p => /https?:|www\.|\.(com|net|org|cc)\b/i.test(p))) chapters.shift()
    return { chapters, hasHeadings: count > 0 }
}

const page = ({ title, paragraphs }) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
h2{font-size:1.35em;line-height:1.5;margin:1.2em 0 1.2em;font-weight:700}
p{margin:0 0 .55em;text-indent:2em}
</style></head><body>${title ? `<h2>${escapeHTML(title)}</h2>` : ''}${
    paragraphs.map(p => `<p>${escapeHTML(p)}</p>`).join('\n')}</body></html>`

export const makeTextBook = async (file, path) => {
    const text = decodeText(await file.arrayBuffer())
    const { chapters, hasHeadings } = splitChapters(text)
    if (!chapters.length) chapters.push({ title: '', paragraphs: ['（這個檔案沒有文字）'], size: 1 })
    const { title, author } = parseFileName(path)
    const urls = new Map()
    const sections = chapters.map((chapter, id) => ({
        id: String(id),
        size: chapter.size * 3 + 1,
        load: () => {
            if (!urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([page(chapter)], { type: 'text/html' })))
            return urls.get(id)
        },
        unload: () => { URL.revokeObjectURL(urls.get(id)); urls.delete(id) },
        createDocument: () => new DOMParser().parseFromString(page(chapter), 'text/html'),
    }))
    const total = chapters.reduce((sum, chapter) => sum + chapter.size, 0) || 1
    let passed = 0
    const toc = []
    chapters.forEach((chapter, i) => {
        if (hasHeadings ? chapter.title : chapters.length > 1) toc.push({
            label: chapter.title || `${Math.round(passed / total * 100)}%　${chapter.paragraphs[0].slice(0, 18)}`,
            href: String(i),
        })
        passed += chapter.size
    })
    const han = /[\u4e00-\u9fff]/.test(text.slice(0, 4000))
    return {
        metadata: { title, author, language: han ? 'zh' : 'en' },
        sections, toc,
        resolveHref: href => ({ index: Number(href), anchor: () => 0 }),
        splitTOCHref: href => [href, null],
        getTOCFragment: doc => doc.documentElement,
        isExternal: href => /^\w+:/.test(href),
        destroy: () => { for (const url of urls.values()) URL.revokeObjectURL(url) },
    }
}
