// A small EPUB made on the spot, for checks that need a particular page.
import { crc32 } from 'node:zlib'
import { writeFileSync } from 'node:fs'

export const zip = files => {
    const parts = [], list = []
    let at = 0
    for (const [name, content] of files) {
        const data = Buffer.from(content), id = Buffer.from(name), head = Buffer.alloc(30)
        head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6)
        head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(id.length, 26)
        const entry = Buffer.alloc(46)
        entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(at, 42)
        parts.push(head, id, data); list.push(entry, id)
        at += 30 + id.length + data.length
    }
    const size = list.reduce((sum, b) => sum + b.length, 0), end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16)
    return Buffer.concat([...parts, ...list, end])
}
/** `pages` are the bodies of the chapters; `files` are extra [name, content] pairs. */
export const makeEpub = (path, { title, pages, files = [], fixed, dir }) => {
    const items = pages.map((_, i) => `<item id="p${i}" href="p${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')
    writeFileSync(path, zip([
        ['mimetype', 'application/epub+zip'],
        ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
        ['c.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>zh</dc:language>${fixed ? '<meta property="rendition:layout">pre-paginated</meta>' : ''}</metadata><manifest>${items}${files.map(([name], i) => `<item id="f${i}" href="${name}" media-type="image/svg+xml"/>`).join('')}</manifest><spine${dir ? ` page-progression-direction="${dir}"` : ''}>${pages.map((_, i) => `<itemref idref="p${i}"/>`).join('')}</spine></package>`],
        ...pages.map((body, i) => [`p${i}.xhtml`, `<html xmlns="http://www.w3.org/1999/xhtml"><head><title/>${fixed ? `<meta name="viewport" content="${fixed}"/>` : ''}</head><body>${body}</body></html>`]),
        ...files,
    ]))
}
