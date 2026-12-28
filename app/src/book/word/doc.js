// Word files up to 2003 (.doc): a small file system with the text in pieces and the
// formats in tables beside it. Read here are the text, headings, tables and notes;
// pictures are not.
import { decodeText } from '../../text/encoding.js'
import { esc, makeWordBook } from './book.js'
import { Counter } from './numbers.js'

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
export const isOldOffice = bytes => SIGNATURE.every((byte, i) => bytes[i] === byte)

/** The files in a "compound file". */
const openStore = buffer => {
    const view = new DataView(buffer), bytes = new Uint8Array(buffer)
    const size = 1 << view.getUint16(30, true), small = 1 << view.getUint16(32, true), least = view.getUint32(56, true)
    const at = sector => (sector + 1) * size, most = Math.ceil(buffer.byteLength / size)
    const END = 0xfffffffa
    const table = []
    const addTable = sector => { for (let i = 0; i < size / 4 && at(sector) + i * 4 + 4 <= buffer.byteLength; i++) table.push(view.getUint32(at(sector) + i * 4, true)) }
    const parts = []
    for (let i = 0; i < 109; i++) { const sector = view.getUint32(76 + i * 4, true); if (sector < END) parts.push(sector) }
    for (let next = view.getUint32(68, true), n = 0; next < END && n < most; n++) {
        for (let i = 0; i < size / 4 - 1; i++) { const sector = view.getUint32(at(next) + i * 4, true); if (sector < END) parts.push(sector) }
        next = view.getUint32(at(next) + size - 4, true)
    }
    parts.forEach(addTable)
    const chain = (first, next, limit) => { const out = []; for (let s = first; s < END && s !== undefined && out.length <= limit; s = next[s]) out.push(s); return out }
    const gather = (sectors, from, unit, source, length) => {
        const out = new Uint8Array(Math.min(length, sectors.length * unit))
        sectors.forEach((sector, i) => { if (i * unit < out.length) out.set(source.subarray(from(sector), from(sector) + Math.min(unit, out.length - i * unit)), i * unit) })
        return out
    }
    const read = (first, length) => gather(chain(first, table, most), at, size, bytes, length ?? Infinity)
    const directory = read(view.getUint32(48, true)), list = new DataView(directory.buffer), files = new Map()
    // only what lies at the top: a document put inside another one brings files with the same names
    const top = new Set(), next = [directory.length >= 128 ? list.getUint32(76, true) : END]
    while (next.length) {
        const n = next.pop()
        if (n >= directory.length / 128 || top.has(n)) continue
        top.add(n)
        next.push(list.getUint32(n * 128 + 68, true), list.getUint32(n * 128 + 72, true))
    }
    let root
    for (let i = 0; i + 128 <= directory.length; i += 128) {
        const length = list.getUint16(i + 64, true), kind = directory[i + 66]
        if (!kind || length < 2 || length > 64) continue
        const name = new TextDecoder('utf-16le').decode(directory.subarray(i, i + length - 2)), entry = { first: list.getUint32(i + 116, true), length: list.getUint32(i + 120, true) }
        if (kind === 5) root = entry
        else if (kind === 2 && !files.has(name) && (top.has(i / 128) || top.size < 2)) files.set(name, entry)
    }
    const smallTable = [], smalls = read(view.getUint32(60, true)), smallView = new DataView(smalls.buffer)
    for (let i = 0; i + 4 <= smalls.length; i += 4) smallTable.push(smallView.getUint32(i, true))
    const smallData = root ? read(root.first, root.length) : new Uint8Array()
    return {
        has: name => files.has(name),
        get: name => {
            const file = files.get(name)
            if (!file) return null
            return file.length < least ? gather(chain(file.first, smallTable, smallTable.length), sector => sector * small, small, smallData, file.length) : read(file.first, file.length)
        },
    }
}

const latin = new TextDecoder('windows-1252'), wide = new TextDecoder('utf-16le')
/** Goes through a list of changes to a format: calls back with a code and its value. */
const eachChange = (bytes, from, to, tell) => {
    while (from + 2 <= to) {
        const code = bytes[from] | bytes[from + 1] << 8
        from += 2
        let size = [1, 1, 2, 4, 2, 2, 0, 3][code >> 13]
        if (code >> 13 === 6) { size = code === 0xd608 || code === 0xd606 ? (bytes[from] | bytes[from + 1] << 8) + 1 : bytes[from] + 1 }
        tell(code, bytes[from] | (size > 1 ? bytes[from + 1] << 8 : 0))
        from += size
    }
}

// in the order in which Word counts them
const KINDS = 'decimal upperRoman lowerRoman upperLetter lowerLetter ordinal cardinalText ordinalText hex chicago ideographDigital japaneseCounting aiueo iroha decimalFullWidth decimalHalfWidth japaneseLegal japaneseDigitalTenThousand decimalEnclosedCircle decimalFullWidth2 aiueoFullWidth irohaFullWidth decimalZero bullet ganada chosung decimalEnclosedFullstop decimalEnclosedParen decimalEnclosedCircleChinese ideographEnclosedCircle ideographTraditional ideographZodiac ideographZodiacTraditional taiwaneseCounting ideographLegalTraditional taiwaneseCountingThousand taiwaneseDigital chineseCounting chineseLegalSimplified chineseCountingThousand japaneseDigital koreanDigital koreanCounting koreanLegal koreanDigital2'.split(' ')

/** What a paragraph or a style says about itself. */
const readFormat = (bytes, from, to, format) => {
    eachChange(bytes, from, to, (code, value) => {
        if (code === 0x2403 || code === 0x2461) format.align = value & 0xff
        else if (code === 0x2416) format.inTable = !!(value & 0xff)
        else if (code === 0x2417) format.rowEnd = !!(value & 0xff)
        else if (code === 0x2407) format.breaks = !!(value & 0xff)
        else if (code === 0x2640) format.outline = value & 0xff
        else if (code === 0x260a) format.listLevel = value & 0xff
        else if (code === 0x460b) format.list = value
    })
    return format
}
/** The styles: number → what their paragraphs are like. */
const readStyles = (table, from, length) => {
    const view = new DataView(table.buffer), u16 = at => view.getUint16(at, true), styles = [], end = from + length
    const base = u16(from + 4), count = u16(from + 2)
    for (let i = 0, at = from + 2 + u16(from); i < count && at + 2 <= end; i++) {
        const size = u16(at), start = at + 2
        at = start + size + size % 2
        if (!size || (u16(start + 2) & 15) !== 1) continue
        const style = { based: u16(start + 2) >> 4 }, changes = start + base + 2 + u16(start + base) * 2 + 2
        if (changes + 4 <= at) readFormat(table, changes + 4, Math.min(at, changes + 2 + u16(changes)), style)
        styles[i] = style
    }
    const whole = (i, depth = 0) => styles[i] && depth < 12 ? { ...whole(styles[i].based, depth + 1), ...styles[i] } : {}
    return styles.map((_, i) => whole(i))
}
/** The automatic lists: number → levels, as the counter wants them. */
const readLists = (table, at, uses) => {
    const view = new DataView(table.buffer), u16 = at => view.getUint16(at, true), u32 = at => view.getUint32(at, true)
    const readLevel = () => {
        const kind = table[at + 4], start = u32(at), changes = table[at + 24] + table[at + 25], legal = !!(table[at + 5] & 4), follow = table[at + 15]
        at += 28 + changes
        const length = u16(at), codes = Array.from({ length }, (_, i) => u16(at + 2 + i * 2))
        at += 2 + length * 2
        const format = kind === 255 ? 'none' : KINDS[kind] ?? 'decimal', text = codes.map(c => c < 9 ? `%${c + 1}` : String.fromCharCode(c)).join('')
        return { start, format, text, legal, follow, font: codes[0] === 0xf0b7 ? 'Symbol' : codes[0] >= 0xf000 ? 'Wingdings' : '' }
    }
    const heads = Array.from({ length: u16(at) }, (_, i) => ({ id: u32(at + 2 + i * 28), simple: table[at + 2 + i * 28 + 26] & 1 }))
    at += 2 + heads.length * 28
    const shared = new Map(heads.map(({ id, simple }) => [id, Array.from({ length: simple ? 1 : 9 }, readLevel)]))
    const lists = new Map(), count = u32(uses), items = Array.from({ length: count }, (_, i) => ({ id: u32(uses + 4 + i * 16), changed: table[uses + 4 + i * 16 + 12] }))
    at = uses + 4 + count * 16
    items.forEach(({ id, changed }, i) => {
        const levels = [...shared.get(id) ?? []], from = {}
        at += 4
        for (let n = 0; n < changed; n++) {
            const start = u32(at), flags = table[at + 4], level = flags & 15
            at += 8
            if (flags & 32) levels[level] = readLevel()
            if (flags & 16) from[level] = flags & 32 ? levels[level].start : start
        }
        lists.set(i + 1, { shared: id, levels, from })
    })
    return lists
}

export const makeDoc = async (buffer, { title, author }) => {
    const store = openStore(buffer)
    if (store.has('EncryptedPackage')) throw Object.assign(new Error('encrypted'), { code: 'locked' })
    const main = store.get('WordDocument')
    if (!main) throw Object.assign(new Error('not a Word file'), { code: 'unsupported' })
    const view = new DataView(main.buffer), u16 = at => view.getUint16(at, true), u32 = at => view.getUint32(at, true)
    const flags = u16(10)
    if (flags & 0x100) throw Object.assign(new Error('encrypted'), { code: 'locked' })
    // Word 95 and before had no Unicode and no tables of this kind
    if (u16(0) !== 0xa5ec || u16(2) < 106) {
        const paragraphs = decodeText(main.slice(u32(24), u32(28)).buffer).replace(/\x13[^\x14\x15]*\x14?|\x15/g, '').split(/[\r\x07\x0c]/)
        return makeWordBook({ title, author, blocks: paragraphs.map(text => clean(text)).map(text => ({ tag: 'p', inner: esc(text), text })) })
    }
    const table = store.get(flags & 0x200 ? '1Table' : '0Table')
    if (!table) throw new Error('the tables are missing')
    const tables = new DataView(table.buffer), lengths = [u32(0x4c), u32(0x50)]

    // ---- the text, piece by piece
    let at = u32(0x1a2)
    const end = at + u32(0x1a6), pieces = []
    while (at < end && table[at] === 1) at += 3 + tables.getUint16(at + 1, true)
    if (table[at] !== 2) throw new Error('the text is missing')
    const size = tables.getUint32(at + 1, true), count = (size - 4) / 12
    at += 5
    let text = ''
    for (let i = 0; i < count; i++) {
        const from = tables.getUint32(at + i * 4, true), to = tables.getUint32(at + i * 4 + 4, true), place = tables.getUint32(at + (count + 1) * 4 + i * 8 + 2, true)
        const narrow = !!(place & 0x40000000), start = narrow ? (place & 0x3fffffff) / 2 : place & 0x3fffffff, unit = narrow ? 1 : 2
        pieces.push({ from, to, start, unit })
        text += (narrow ? latin : wide).decode(main.subarray(start, start + (to - from) * unit)).padEnd(to - from, ' ')
    }

    // ---- styles and lists; a file without sound ones is still worth reading
    const attempt = (read, fallback) => { try { return read() } catch (error) { console.warn(error); return fallback } }
    const styles = attempt(() => readStyles(table, u32(0xa2), u32(0xa6)), [])
    const lists = attempt(() => u32(0x2e6) && u32(0x2ee) ? readLists(table, u32(0x2e2), u32(0x2ea)) : new Map(), new Map()), counter = new Counter(lists)
    const numberOf = ({ list, listLevel = 0 }) => {
        const number = list && list < 2047 ? counter.next(list, listLevel) : ''
        return number && number + (lists.get(list).levels[listLevel].follow === 2 || /[、．。，）】」〕：]$/.test(number) ? '' : ' ')
    }

    // ---- the format of each paragraph, by the place of its end in the file
    const formats = new Map(), plc = u32(0x102), pages = (u32(0x106) - 4) / 8
    for (let i = 0; i < pages; i++) {
        const page = (tables.getUint32(plc + (pages + 1) * 4 + i * 4, true) & 0x3fffff) * 512
        if (page + 512 > main.length) continue
        const runs = main[page + 511]
        for (let k = 0; k < runs; k++) {
            const to = u32(page + (k + 1) * 4), offset = main[page + (runs + 1) * 4 + k * 13] * 2
            if (!offset) { formats.set(to, { style: 0 }); continue }
            let from = page + offset, length = main[from] * 2 - 1
            if (!main[from]) { from++; length = main[from] * 2 }
            const format = { style: u16(from + 1) }
            readFormat(main, from + 3, from + 1 + length, format)
            formats.set(to, format)
        }
    }
    let piece = 0
    const formatAt = position => {
        while (piece < pieces.length - 1 && position >= pieces[piece].to) piece++
        const { from, start, unit } = pieces[piece] ?? {}
        const own = formats.get(start + (position - from + 1) * unit) ?? {}
        return { ...styles[own.style ?? 0], ...own }
    }

    // ---- paragraphs, and cells of tables
    const blocks = [], notes = new Map(), noteTexts = text.slice(lengths[0], lengths[0] + lengths[1]).split('\x02').slice(1).map(t => clean(t).trim())
    let rows = [], row = [], cell = [], breaks = false, from = 0, noted = 0
    const closeTable = () => {
        if (row.length) rows.push(row)
        if (rows.length) blocks.push({ tag: '', inner: `<table class="lined"><tbody>${rows.map(cells => `<tr>${cells.map(lines => `<td>${lines.map(l => `<p>${esc(l)}</p>`).join('')}</td>`).join('')}</tr>`).join('')}</tbody></table>`, text: rows.flat(2).join('\n'), breaks })
        if (rows.length) breaks = false
        rows = []; row = []; cell = []
    }
    for (let i = 0; i < Math.min(lengths[0], text.length); i++) {
        const sign = text[i]
        if (sign !== '\r' && sign !== '\x07' && sign !== '\x0c') continue
        const raw = text.slice(from, i), format = formatAt(i)
        from = i + 1
        if (sign === '\x07' || format.inTable) {
            if (format.rowEnd && sign === '\x07') { if (row.length) rows.push(row); row = []; cell = []; continue }
            const line = clean(raw)
            cell.push((line.trim() ? numberOf(format) : '') + line)
            if (sign === '\x07') { row.push(cell); cell = [] }
            continue
        }
        closeTable()
        let level = format.style >= 1 && format.style <= 9 ? format.style : format.outline < 9 ? format.outline + 1 : 0
        const line = clean(raw), found = []
        if (!line.trim()) level = 0
        const number = line.trim() ? numberOf(format) : ''
        const inner = esc(number + line).replaceAll('\n', '<br>').replace(/\x02/g, () => {
            const n = ++noted, note = noteTexts[n - 1]
            if (!note) return ''
            notes.set(n, `<p id="b-note-${n}"><a href="#from-${n}">${n}.</a> ${esc(note)}</p>`); found.push(n)
            return `<a id="b-from-${n}" href="#note-${n}"><sup>${n}</sup></a>`
        })
        blocks.push({
            tag: level ? `h${Math.min(6, level)}` : 'p', inner, text: number + line.replace(/\x02/g, ''), level, breaks: breaks || format.breaks, notes: found, names: found.flatMap(n => [`note-${n}`, `from-${n}`]),
            style: format.align === 1 ? 'text-align:center' : format.align === 2 ? 'text-align:end' : '',
        })
        breaks = sign === '\x0c'
    }
    closeTable()
    return makeWordBook({ blocks, notes, title, author })
}
/** Without the codes of fields, and with signs that have a letter of their own. */
const clean = text => {
    let out = '', telling = []
    for (const c of text) {
        if (c === '\x13') telling.push(true)
        else if (c === '\x14') telling[telling.length - 1] = false
        else if (c === '\x15') telling.pop()
        else if (telling.some(Boolean)) continue
        else if (c === '\x0b') out += '\n'
        else if (c === '\x1e') out += '\u2011'
        else if (c === '\x1f') out += '\u00ad'
        else if (c === '\t') out += '\u2003'
        else if (c === '\x02' || c >= ' ') out += c
    }
    return out
}
