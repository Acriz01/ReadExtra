// Word files since 2007 (.docx, .docm): XML in a zip.
import { isDark } from '../../text/colour.js'
import { Counter, symbol } from './numbers.js'
import { esc, makeWordBook } from './book.js'
import { mathML } from './math.js'

const kids = (el, name) => [...el?.children ?? []].filter(c => c.localName === name)
const kid = (el, name) => [...el?.children ?? []].find(c => c.localName === name)
const deep = (el, name) => el ? [...el.getElementsByTagNameNS('*', name)] : []
// the prefixes are the same in every file that Word writes; attributes of other programs may have none
const attr = (el, name) => el?.getAttribute('w:' + name) ?? el?.getAttribute(name) ?? undefined
const link = (el, name) => [...el?.attributes ?? []].find(a => a.localName === name && /relationships/.test(a.namespaceURI ?? ''))?.value
const val = (el, name) => { const it = kid(el, name); return it && (attr(it, 'val') ?? '') }
const on = (el, name) => { const it = kid(el, name); return it ? !/^(0|false|off|none)$/.test(attr(it, 'val') ?? '1') : undefined }
const number = value => { const n = parseFloat(value); return Number.isFinite(n) ? n : undefined }
const set = (into, values) => { for (const [k, v] of Object.entries(values)) if (v !== undefined) into[k] = v; return into }
const parse = text => { const doc = new DOMParser().parseFromString(text, 'application/xml'); return doc.querySelector('parsererror') ? null : doc.documentElement }

const HIGHLIGHT = { yellow: '#ffef7a', green: '#a9f0a0', cyan: '#a5eef2', magenta: '#f7b4ee', blue: '#b3c3ff', red: '#ffb3ab', darkBlue: '#9fb2e8', darkCyan: '#9ed6d6', darkGreen: '#a6d3a0', darkMagenta: '#dcaedd', darkRed: '#e3b0aa', darkYellow: '#e0d694', darkGray: '#c5c8cc', lightGray: '#e2e4e7', black: '#c5c8cc' }

const paragraphOf = pPr => {
    if (!pPr) return {}
    const ind = kid(pPr, 'ind'), spacing = kid(pPr, 'spacing'), num = kid(pPr, 'numPr')
    // 0 letters says: no longer the letters of the style, but the width in points
    const chars = (name, name2) => { const n = number(attr(ind, name) ?? attr(ind, name2)); return n === undefined ? undefined : n / 100 || null }
    const twips = (name, name2) => number(attr(ind, name) ?? attr(ind, name2))
    const hanging = chars('hangingChars'), first = chars('firstLineChars') ?? (hanging ? -hanging : hanging)
    return set({}, {
        align: val(pPr, 'jc'), outline: number(val(pPr, 'outlineLvl')), breaks: on(pPr, 'pageBreakBefore'), stays: on(pPr, 'keepNext'),
        // a width in letters goes before one in points
        leftChars: chars('leftChars', 'startChars'), left: twips('left', 'start'),
        firstChars: first ?? (attr(ind, 'firstLineChars') !== undefined ? null : undefined), first: twips('firstLine') ?? (attr(ind, 'hanging') !== undefined ? -twips('hanging') : undefined),
        before: number(attr(spacing, 'before')), after: number(attr(spacing, 'after')),
        list: number(val(num, 'numId')), listLevel: number(val(num, 'ilvl')),
    })
}
const runOf = rPr => {
    if (!rPr) return {}
    const underline = val(rPr, 'u'), colour = val(rPr, 'color'), fonts = kid(rPr, 'rFonts'), shade = attr(kid(rPr, 'shd'), 'fill')
    return set({}, {
        bold: on(rPr, 'b'), italic: on(rPr, 'i'), underline: underline === undefined ? undefined : underline !== 'none', strike: on(rPr, 'strike') || on(rPr, 'dstrike') || (kid(rPr, 'strike') ? false : undefined),
        size: number(val(rPr, 'sz')), colour: colour && (/^[0-9a-f]{6}$/i.test(colour) && !/^0{6}$/.test(colour) ? '#' + colour : null), mark: val(rPr, 'highlight') ?? (/^[0-9a-f]{6}$/i.test(shade ?? '') && !/^f{6}$/i.test(shade) ? '#' + shade : undefined),
        raise: val(rPr, 'vertAlign'), hidden: on(rPr, 'vanish'), caps: on(rPr, 'caps'), small: on(rPr, 'smallCaps'), dots: val(rPr, 'em'), font: attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi'),
    })
}
/** What is said closer to a paragraph wins; a width in points there also ends one in letters from further away. */
const closer = (form, own) => {
    if (own?.left !== undefined && own.leftChars === undefined) delete form.leftChars
    if (own?.first !== undefined && own.firstChars === undefined) delete form.firstChars
    return Object.assign(form, own)
}
const bordered = borders => !!borders && [...borders.children].some(b => !/^(nil|none)$/.test(attr(b, 'val') ?? 'none'))

/** Formats that go through all the styles a style is based on. */
class Styles {
    #styles = new Map()
    #ready = new Map()
    base = { paragraph: {}, run: {} }
    constructor(root) {
        const defaults = kid(root, 'docDefaults')
        this.base = { paragraph: paragraphOf(kid(kid(defaults, 'pPrDefault'), 'pPr')), run: runOf(kid(kid(defaults, 'rPrDefault'), 'rPr')) }
        for (const style of kids(root, 'style')) {
            const id = attr(style, 'styleId'), type = attr(style, 'type')
            this.#styles.set(id, { name: val(style, 'name') ?? '', on: val(style, 'basedOn'), paragraph: paragraphOf(kid(style, 'pPr')), run: runOf(kid(style, 'rPr')), lined: kid(kid(style, 'tblPr'), 'tblBorders') && bordered(kid(kid(style, 'tblPr'), 'tblBorders')) })
            if (type === 'paragraph' && /^(1|true|on)$/.test(attr(style, 'default') ?? '')) this.normal = id
        }
    }
    get(id) {
        if (!this.#ready.has(id)) {
            const chain = []
            for (let at = id; this.#styles.has(at) && chain.length < 20; at = this.#styles.get(at).on) chain.unshift(this.#styles.get(at))
            const all = { name: chain.at(-1)?.name ?? '', paragraph: {}, run: {}, lined: undefined }
            for (const { paragraph, run, lined } of chain) { Object.assign(all.paragraph, paragraph); Object.assign(all.run, run); all.lined = lined ?? all.lined }
            this.#ready.set(id, all)
        }
        return this.#ready.get(id)
    }
}
const levelOf = lvl => ({
    start: number(val(lvl, 'start')) ?? 1, format: val(lvl, 'numFmt') ?? attr(deep(lvl, 'numFmt')[0], 'val') ?? 'decimal', text: val(lvl, 'lvlText') ?? '', suffix: val(lvl, 'suff') ?? 'tab',
    legal: on(lvl, 'isLgl'), font: runOf(kid(lvl, 'rPr')).font, style: val(lvl, 'pStyle'), paragraph: paragraphOf(kid(lvl, 'pPr')),
})
const listsOf = root => {
    const shared = new Map(kids(root, 'abstractNum').map(el => [attr(el, 'abstractNumId'), { levels: [], link: val(el, 'numStyleLink'), named: val(el, 'styleLink'), el }]))
    for (const it of shared.values()) for (const lvl of kids(it.el, 'lvl')) it.levels[+attr(lvl, 'ilvl')] = levelOf(lvl)
    const lists = new Map()
    for (const num of kids(root, 'num')) {
        let id = val(num, 'abstractNumId'), it = shared.get(id)
        if (it?.link) [id, it] = [...shared].find(([, other]) => other.named === it.link) ?? [id, it]
        if (!it) continue
        const levels = [...it.levels], from = {}
        for (const change of kids(num, 'lvlOverride')) {
            const at = +attr(change, 'ilvl'), start = number(val(change, 'startOverride')), own = kid(change, 'lvl')
            if (own) levels[at] = levelOf(own)
            if (start !== undefined) from[at] = start
        }
        lists.set(number(attr(num, 'numId')), { shared: id, levels, from })
    }
    return lists
}

class Converter {
    names = new Set()
    #notes = 0
    #fields = []
    constructor({ styles, lists, relations, wanted }) {
        Object.assign(this, { styles, lists, relations, wanted })
        this.counter = new Counter(lists)
        this.notes = new Map()
    }
    /** The size most of the text has; everything else is larger or smaller than that. */
    measure(body) {
        const sizes = new Map(), base = this.styles.base.run.size ?? 20
        for (const p of deep(body, 'p').slice(0, 4000)) {
            const own = this.styles.get(val(kid(p, 'pPr'), 'pStyle') ?? this.styles.normal).run.size ?? base
            for (const r of deep(p, 'r')) {
                const rPr = kid(r, 'rPr'), size = number(val(rPr, 'sz')) ?? own
                sizes.set(size, (sizes.get(size) ?? 0) + r.textContent.length)
            }
        }
        this.size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 24
    }
    #em(twips) { return twips / (this.size * 10) }

    blocks(parent, into = []) {
        for (const el of parent?.children ?? []) switch (el.localName) {
            case 'p': into.push(...this.paragraph(el)); break
            case 'tbl': into.push(this.table(el)); break
            case 'sdt': this.blocks(kid(el, 'sdtContent'), into); break
            case 'customXml': case 'ins': case 'moveTo': case 'smartTag': this.blocks(el, into); break
            case 'AlternateContent': this.blocks(kid(el, 'Choice') ?? kid(el, 'Fallback'), into); break
        }
        return into
    }
    paragraph(p) {
        const pPr = kid(p, 'pPr'), styleId = val(pPr, 'pStyle') ?? this.styles.normal, style = this.styles.get(styleId), own = paragraphOf(pPr)
        const list = own.list ?? style.paragraph.list, levels = list ? this.lists.get(list)?.levels : null
        const listLevel = own.listLevel ?? (own.list === undefined && levels ? Math.max(0, levels.findIndex(l => l?.style === styleId)) || style.paragraph.listLevel : 0) ?? 0
        const lvl = levels?.[listLevel]
        const form = closer((own.list === undefined ? [lvl?.paragraph, style.paragraph] : [style.paragraph, lvl?.paragraph]).reduce(closer, { ...this.styles.base.paragraph }), own)
        const isTitle = /^(title|標題$)/i.test(style.name) && form.outline === undefined
        const named = /^heading (\d)$/i.exec(style.name)?.[1]
        const level = isTitle ? 0 : form.outline !== undefined && form.outline < 9 ? form.outline + 1 : Number(named ?? 0)
        const isContents = /^(toc \d|table of figures)/i.test(style.name)

        this.now = { runs: [], text: '', pictures: [], names: [], notes: [], after: [], breaks: !!form.breaks, broke: false }
        const now = this.now
        this.inline(p, { ...this.styles.base.run, ...style.run }, level || isTitle)
        let html = '', last
        for (const { open, close, html: part } of now.runs) {
            if (last !== undefined && last.open === open) html += part
            else { html += (last?.close ?? '') + open + part; last = { open, close } }
        }
        html += last?.close ?? ''
        // the numbers of pages are those of the printed page
        if (isContents) { html = html.replace(/(?:<span class="tab">[^<]*<\/span>)(?:<[^>]+>)*\s*[\divxlc-]+\s*((?:<\/[^>]+>)*)$/i, '$1'); now.text = now.text.replace(/\s+[\divxlc-]+$/i, '') }
        if (isContents && now.leads && !html.includes('<a ')) html = `<a href="#${esc(now.leads)}">${html}</a>`
        // a formula in the middle with its number at the side, set with tabs
        if (html.includes('<math')) html = html.replace(/^<span class="tab">[^<]*<\/span>(<math.*?<\/math>)(?:<span class="tab">[^<]*<\/span>(.*))?$/s, (_, math, side = '') => `<span class="eq"><span></span><span>${math.replaceAll('<math>', '<math displaystyle="true">')}</span><span>${side}</span></span>`)

        let label = '', number = ''
        if (lvl && list && (now.text.trim() || now.pictures.length)) {
            label = this.counter.next(list, listLevel)
            if (label) {
                const space = lvl.suffix === 'nothing' ? '' : /[、．。，）】」〕：]$/.test(label) ? '' : ' '
                number = `${esc(label)}${space}`
                now.text = label + space + now.text
            }
        }
        const styles = [], em = (chars, twips) => chars ?? (twips === undefined ? 0 : this.#em(twips))
        const left = Math.max(0, em(form.leftChars, form.left)), first = em(form.firstChars, form.first)
        if (!level && !isTitle) {
            // on a small page, a deep indentation leaves no room for the text
            const deepest = Math.min(left, 8)
            if (deepest > .2) styles.push(`padding-inline-start:min(${deepest.toFixed(2)}em,28%)`)
            const hang = first < 0 ? -Math.min(-first, deepest, 4) : Math.min(first, 6)
            if (Math.abs(hang) > .2 && form.align !== 'center') styles.push(`text-indent:${hang.toFixed(2)}em`)
            // the number fills the hanging part, so later lines start under the words
            if (number && hang < -.2 && form.align !== 'center') number = `<span class="no" style="min-inline-size:${(-hang).toFixed(2)}em">${number}</span>`
            const [before, after] = [form.before, form.after].map(twips => Math.min(1.6, this.#em(twips ?? 0)))
            if (before > .3) styles.push(`margin-block-start:${before.toFixed(2)}em`)
            if (after > .5) styles.push(`margin-block-end:${after.toFixed(2)}em`)
        }
        if (form.stays && !level) styles.push('break-after:avoid')
        if (/^(center|right|end)$/.test(form.align)) styles.push(`text-align:${form.align === 'center' ? 'center' : 'end'}`)
        const block = {
            tag: level ? `h${Math.min(level, 6)}` : isTitle ? 'h1' : 'p', cls: isTitle ? 'title' : isContents ? 'contents' : undefined, inner: number + html, style: styles.join(';'),
            text: now.text, level: now.text.trim() ? level : 0, breaks: now.breaks, pictures: now.pictures, names: now.names, notes: now.notes,
        }
        if (!block.level && level) block.tag = 'p'
        const { after } = now
        // a new part of the document starts a page too, unless it says that it goes on where it is
        const part = kid(pPr, 'sectPr'), next = part && this.parts?.[this.parts.indexOf(part) + 1]
        const broke = now.broke || !!next && val(next, 'type') !== 'continuous'
        const out = [block, ...after]
        // a page break at the end belongs to what follows
        if (broke) out.push({ tag: '', inner: '', text: '', breakNext: true })
        return out
    }
    /** Adds text or HTML in the format of a run. */
    #add(html, run, large) {
        const open = [], close = []
        const wrap = (tag, more = '') => { open.push(`<${tag}${more}>`); close.unshift(`</${tag}>`) }
        const style = []
        if (run.href) wrap('a', ` href="${esc(run.href)}"`)
        const ratio = run.size ? run.size / this.size : 1
        if (!large && Math.abs(ratio - 1) > .06) style.push(`font-size:${Math.min(2, Math.max(.7, ratio)).toFixed(2)}em`)
        if (run.colour) style.push(`color:${run.colour}`)
        const mark = HIGHLIGHT[run.mark] ?? (/^#/.test(run.mark ?? '') ? run.mark : null)
        if (mark) style.push(`background:${mark}`, ...(!run.colour ? [`color:${isDark(mark) ? '#fff' : '#1d2227'}`] : []))
        if (run.small) style.push('font-variant:small-caps')
        if (run.caps) style.push('text-transform:uppercase')
        if (run.dots && run.dots !== 'none') style.push('text-emphasis:filled dot', 'text-emphasis-position:under right')
        if (style.length) wrap('span', ` style="${style.join(';')}"`)
        if (run.bold && !large) wrap('b')
        if (run.italic) wrap('i')
        if (run.underline && !run.href) wrap('u')
        if (run.strike) wrap('s')
        if (run.raise === 'superscript') wrap('sup')
        if (run.raise === 'subscript') wrap('sub')
        this.now.runs.push({ open: open.join(''), close: close.join(''), html })
    }
    inline(parent, run, large) {
        const { now } = this
        for (const el of parent.children) switch (el.localName) {
            case 'r': this.run(el, run, large); break
            case 'hyperlink': {
                const id = link(el, 'id'), anchor = attr(el, 'anchor'), to = id ? this.relations.get(id)?.target : ''
                this.inline(el, { ...run, href: to || (anchor ? '#' + anchor : undefined) }, large); break
            }
            case 'fldSimple': case 'ins': case 'moveTo': case 'smartTag': case 'customXml': case 'dir': case 'bdo': this.inline(el, run, large); break
            case 'sdt': if (kid(el, 'sdtContent')) this.inline(kid(el, 'sdtContent'), run, large); break
            case 'bookmarkStart': {
                const name = attr(el, 'name')
                if (this.wanted.has(name) && !this.names.has(name)) { this.names.add(name); now.names.push(name); now.runs.push({ open: '', close: '', html: `<a id="b-${esc(name)}"></a>` }) }
                break
            }
            case 'oMath': now.runs.push({ open: '', close: '', html: mathML(el) }); now.text += el.textContent; break
            case 'oMathPara': for (const math of kids(el, 'oMath')) { now.runs.push({ open: '', close: '', html: mathML(math, true) }); now.text += math.textContent } break
            case 'AlternateContent': this.inline(kid(el, 'Choice') ?? kid(el, 'Fallback'), run, large); break
        }
    }
    run(r, inherited, large) {
        const { now } = this, rPr = kid(r, 'rPr'), named = val(rPr, 'rStyle')
        const own = runOf(rPr), run = { ...inherited, ...(named ? this.styles.get(named).run : {}), ...own }
        const field = this.#fields.at(-1)
        if (field?.href) run.href = field.href
        if (run.hidden) return
        const text = (value, more = value) => { this.#add(esc(value), run, large); now.text += more }
        const walk = parent => {
            for (const el of parent.children) {
                const code = el.localName
                if (code === 'fldChar') {
                    const type = attr(el, 'fldCharType')
                    if (type === 'begin') this.#fields.push({ code: '', telling: true })
                    else if (type === 'separate' && this.#fields.length) {
                        const field = this.#fields.at(-1), [, inside, to] = /^\s*HYPERLINK\s+(\\l\s+)?"([^"]*)"/i.exec(field.code) ?? []
                        field.telling = false
                        const place = /\\l\s+"([^"]+)"/.exec(field.code)?.[1]
                        now.leads ??= /^\s*PAGEREF\s+(\S+)/i.exec(field.code)?.[1]
                        if (to !== undefined) field.href = inside ? '#' + to : to || '#' + place
                        if (field.href) run.href = field.href
                    } else if (type === 'end') { this.#fields.pop(); run.href = this.#fields.at(-1)?.href ?? inherited.href }
                    continue
                }
                if (code === 'instrText') { if (this.#fields.length) this.#fields.at(-1).code += el.textContent; continue }
                if (this.#fields.some(field => field.telling)) continue
                switch (code) {
                    case 't': text(el.textContent); break
                    case 'tab': case 'ptab': this.#add('<span class="tab">\u2003</span>', run, large); now.text += ' '; break
                    case 'cr': this.#add('<br>', run, large); now.text += '\n'; break
                    case 'br':
                        if (attr(el, 'type') === 'page' || attr(el, 'type') === 'column') { now.text.trim() || now.pictures.length ? now.broke = true : now.breaks = true }
                        else { this.#add('<br>', run, large); now.text += '\n' }
                        break
                    case 'noBreakHyphen': text('\u2011', '-'); break
                    case 'softHyphen': text('\u00ad', ''); break
                    case 'sym': text(symbol(parseInt(attr(el, 'char'), 16), attr(el, 'font'))); break
                    case 'ruby': {
                        const part = name => deep(kid(el, name), 't').map(t => t.textContent).join('')
                        this.#add(`<ruby>${esc(part('rubyBase'))}<rt>${esc(part('rt'))}</rt></ruby>`, run, large); now.text += part('rubyBase'); break
                    }
                    case 'footnoteReference': case 'endnoteReference': {
                        const id = code[0] + attr(el, 'id'), body = this.noteBodies?.get(id)
                        if (!body) break
                        const n = ++this.#notes
                        now.notes.push(id); now.names.push(`from-${n}`)
                        this.#add(`<a id="b-from-${n}" href="#note-${n}"><sup>${n}</sup></a>`, { ...run, raise: undefined, href: undefined, underline: false }, large)
                        this.pendingNotes.push({ id, n, body }); break
                    }
                    case 'drawing': case 'pict': case 'object': this.picture(el, run, large); break
                    case 'AlternateContent': walk(kid(el, 'Choice') ?? kid(el, 'Fallback')); break
                }
            }
        }
        walk(r)
    }
    picture(el, run, large) {
        const { now } = this
        const found = [...deep(el, 'blip'), ...deep(el, 'imagedata')]
        for (const image of found) {
            const target = this.relations.get(link(image, 'embed') ?? link(image, 'id') ?? link(image, 'pict'))
            if (!target || target.outside) continue
            // the size of the frame around it, or in a shape of the old kind the size of the shape
            const extent = image.localName === 'blip' && deep(el, 'extent')[0], shape = image.closest?.('*|shape') ?? image.parentElement
            const width = extent ? number(extent.getAttribute('cx')) / 9525 : (([, n, unit]) => n * ({ pt: 4 / 3, in: 96, cm: 37.8, mm: 3.78, px: 1 }[unit] ?? 1))(/(?:^|;)\s*width:([\d.]+)(\w*)/.exec(shape?.getAttribute('style') ?? '') ?? [, NaN])
            if (/\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(target.path)) {
                now.pictures.push(target.path)
                this.#add(`<img data-picture="${esc(target.path)}" alt="${esc(deep(el, 'docPr')[0]?.getAttribute('descr') ?? '')}"${width ? ` style="max-width:min(100%,${Math.round(width)}px)"` : ''}>`, { href: run.href }, large)
            } else this.#add('<span class="no-picture">▧</span>', {}, large)
        }
        for (const box of deep(el, 'txbxContent')) {
            // the same text is there again for old versions of Word
            if (box.parentElement.closest('*|Fallback') && !el.closest('*|Fallback')) continue
            const outer = this.now, inner = this.blocks(box)
            this.now = outer
            if (!inner.some(block => block.text?.trim() || block.pictures?.length)) continue
            now.after.push(this.#together(inner, html => `<div class="box">${html}</div>`))
        }
    }
    /** Several blocks as one that is not divided. */
    #together(blocks, frame) {
        const html = blocks.filter(b => b.inner).map(({ tag, inner, style, cls }) => tag ? `<${/^h/.test(tag) ? 'p' : tag}${cls ? ` class="${cls}"` : ''}${style ? ` style="${esc(style)}"` : ''}>${/^h/.test(tag) ? `<b>${inner}</b>` : inner}</${/^h/.test(tag) ? 'p' : tag}>` : inner).join('')
        const all = name => blocks.flatMap(block => block[name] ?? [])
        return { tag: '', inner: frame(html), text: blocks.map(b => b.text ?? '').join('\n'), pictures: all('pictures'), names: all('names'), notes: all('notes') }
    }
    table(tbl) {
        const tblPr = kid(tbl, 'tblPr'), own = kid(tblPr, 'tblBorders'), outer = this.now
        const rows = kids(tbl, 'tr').concat(kids(tbl, 'sdt').flatMap(sdt => kids(kid(sdt, 'sdtContent'), 'tr')))
        const lined = own ? bordered(own) : this.styles.get(val(tblPr, 'tblStyle')).lined || deep(tbl, 'tcBorders').some(bordered)
        const grid = [], above = new Map(), parts = []
        for (const tr of rows) {
            if (kid(kid(tr, 'trPr'), 'del')) continue
            const row = []
            let column = number(val(kid(tr, 'trPr'), 'gridBefore')) ?? 0
            if (column) row.push({ span: column, rows: 1, html: '' })
            for (const tc of kids(tr, 'tc').concat(kids(tr, 'sdt').flatMap(sdt => kids(kid(sdt, 'sdtContent'), 'tc')))) {
                const tcPr = kid(tc, 'tcPr'), span = number(val(tcPr, 'gridSpan')) ?? 1, merge = kid(tcPr, 'vMerge')
                if (merge && (attr(merge, 'val') ?? 'continue') === 'continue' && above.has(column)) { above.get(column).rows++; column += span; continue }
                const blocks = this.blocks(tc), fill = attr(kid(tcPr, 'shd'), 'fill'), cell = { span, rows: 1, html: '' }
                parts.push(...blocks)
                cell.html = this.#together(blocks, html => html).inner
                if (/^[0-9a-f]{6}$/i.test(fill ?? '') && !/^f{6}$/i.test(fill)) cell.style = `background:#${fill}${isDark('#' + fill) ? ';color:#fff' : ''}`
                merge ? above.set(column, cell) : above.delete(column)
                row.push(cell); column += span
            }
            grid.push(row)
        }
        this.now = outer
        // columns as wide as in the document, as far as the page allows
        const wide = kids(kid(tbl, 'tblGrid'), 'gridCol').map(col => number(attr(col, 'w')) ?? 0), sum = wide.reduce((a, b) => a + b, 0)
        const columns = wide.length > 1 && wide.every(w => w > sum * .02)
        const block = this.#together(parts, () => `<table${columns ? ` style="width:min(100%,${(this.#em(sum) / .86).toFixed(1)}em)"` : ''} class="${lined ? 'lined' : ''}${grid.length <= 14 || grid.some(row => row.some(({ html }) => html.includes('<img'))) ? ' whole' : ''}">${columns ? `<colgroup>${wide.map(w => `<col style="width:${(w / sum * 100).toFixed(1)}%">`).join('')}</colgroup>` : ''}<tbody>${grid.map(row => `<tr>${row.map(({ span, rows, html, style }) => `<td${span > 1 ? ` colspan="${span}"` : ''}${rows > 1 ? ` rowspan="${rows}"` : ''}${style ? ` style="${style}"` : ''}>${html}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
        return block
    }
}

/** Where a part lies in the file. No URL is made for this: on Windows its rules are different. */
export const placeOf = (target, base = '') => {
    const out = []
    for (const step of (/^[\\/]/.test(target) ? target : base + target).replace(/[?#].*$/, '').split(/[\\/]+/)) step === '..' ? out.pop() : step && step !== '.' && out.push(step)
    try { return decodeURIComponent(out.join('/')) } catch { return out.join('/') }
}
const relationsOf = (text, base) => new Map(kids(text ? parse(text) : null, 'Relationship').map(el => {
    const target = el.getAttribute('Target') ?? '', outside = el.getAttribute('TargetMode') === 'External'
    const path = outside ? target : placeOf(target, base)
    return [el.getAttribute('Id'), { target: outside ? target : '', path, outside, type: el.getAttribute('Type') ?? '' }]
}))

const mainPart = async loader => {
    const start = [...relationsOf(await loader.loadText('_rels/.rels'), '').values()].find(({ type }) => /\/officeDocument$/.test(type))
    return start?.path ?? 'word/document.xml'
}
export const isDocx = loader => loader.entries.some(({ filename }) => /^word[\\/]/i.test(filename))

const ANYBODY = /^(user\d*|admin.*|owner|root|pc|home|windows.*|microsoft.*|office.*|asus|acer|hp|dell|lenovo|msi|gigabyte|toshiba|sony|samsung|python-docx|unknown|作者|使用者|用户|未定义)$/i
/** Who wrote it, unless that is only the name of a computer. */
export const authorOf = async loader => {
    const core = [...relationsOf(await loader.loadText('_rels/.rels'), '').values()].find(({ type }) => /core-properties$/.test(type))?.path ?? 'docProps/core.xml'
    const text = await loader.loadText(core), name = (text && kid(parse(text), 'creator')?.textContent.trim()) || ''
    return name.length > 1 && name.length < 60 && !ANYBODY.test(name) ? name : ''
}

export const makeDocx = async (loader, { title, author }) => {
    const named = await mainPart(loader), has = name => loader.entries.some(({ filename }) => filename.replace(/^\//, '').toLowerCase() === name.toLowerCase())
    // whatever the file says about itself, the text is nearly always here
    const main = has(named) || !has('word/document.xml') ? named : 'word/document.xml', folder = main.replace(/[^/]*$/, '')
    const relations = relationsOf(await loader.loadText(`${folder}_rels/${main.slice(folder.length)}.rels`), folder)
    const part = async kind => { const it = [...relations.values()].find(({ type, outside }) => !outside && type.endsWith('/' + kind)); const text = it && await loader.loadText(it.path); return text ? { root: parse(text), path: it.path } : {} }
    const text = await loader.loadText(main), root = text && parse(text)
    if (!root) throw new Error('no text in the document')
    const [styles, numbering, footnotes, endnotes] = await Promise.all(['styles', 'numbering', 'footnotes', 'endnotes'].map(part))
    const body = kid(root, 'body') ?? root
    const wanted = new Set([...deep(body, 'hyperlink').map(el => attr(el, 'anchor')), ...[...text.matchAll(/HYPERLINK[^<]*?\\l\s*(?:"|&quot;)([^"&<]+)/g)].map(m => m[1]), ...[...text.matchAll(/PAGEREF\s+([^\s<]+)/g)].map(m => m[1])].filter(Boolean))
    const converter = new Converter({ styles: new Styles(styles.root), lists: listsOf(numbering.root), relations, wanted })
    converter.measure(body)
    converter.parts = deep(body, 'sectPr')
    converter.noteBodies = new Map()
    converter.pendingNotes = []
    for (const [root, name, mark] of [[footnotes.root, 'footnote', 'f'], [endnotes.root, 'endnote', 'e']])
        for (const el of kids(root, name)) if (!attr(el, 'type') || attr(el, 'type') === 'normal') converter.noteBodies.set(mark + attr(el, 'id'), el)

    const blocks = []
    let breaks = false
    for (const block of converter.blocks(body)) {
        if (block.breakNext) { breaks = true; continue }
        if (breaks) { block.breaks = true; breaks = false }
        blocks.push(block)
    }
    const notes = new Map()
    for (const { id, n, body } of converter.pendingNotes) {
        const inner = converter.blocks(body).map(block => block.inner).filter(Boolean).join('<br>')
        notes.set(id, `<p id="b-note-${n}"><a href="#from-${n}">${n}.</a> ${inner}</p>`)
        const block = blocks.find(block => block.notes?.includes(id))
        block?.names.push(`note-${n}`)
    }
    // the last section says how the page is set
    const direction = val(kid(body, 'sectPr'), 'textDirection') ?? ''
    return makeWordBook({
        blocks, notes, title, author, vertical: /^(tbRl|tb|rl|tbRlV|rlV)$/.test(direction) && direction !== 'tb',
        loadPicture: path => loader.loadBlob(path, { svg: 'image/svg+xml', jpg: 'image/jpeg' }[path.split('.').pop().toLowerCase()] ?? `image/${path.split('.').pop().toLowerCase()}`),
    })
}
