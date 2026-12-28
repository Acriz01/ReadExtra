// Opens any reflowable or comic book. PDF has a viewer of its own.
import { makeZipLoader } from '../../vendor/foliate-js/view.js'
import { EPUB } from '../../vendor/foliate-js/epub.js'
import { MOBI, isMOBI } from '../../vendor/foliate-js/mobi.js'
import { makeFB2 } from '../../vendor/foliate-js/fb2.js'
import { makeComicBook } from '../../vendor/foliate-js/comic-book.js'
import { unzlibSync } from '../../vendor/foliate-js/vendor/fflate.js'
import { extOf, parseFileName } from '../library/files.js'
import { makeTextBook } from './txt.js'
import { authorOf, isDocx, makeDocx } from './word/docx.js'
import { isOldOffice, makeDoc } from './word/doc.js'

const starts = async (file, ...bytes) => {
    const head = new Uint8Array(await file.slice(0, bytes.length).arrayBuffer())
    return bytes.every((byte, i) => head[i] === byte)
}
export const isPDF = file => starts(file, 0x25, 0x50, 0x44, 0x46)
const isZip = file => starts(file, 0x50, 0x4b, 0x03, 0x04)

/** EPUBs in the wild get file names wrong in letter case or escaping. */
const forgiving = loader => {
    const names = new Map()
    for (const { filename } of loader.entries) names.set(filename.toLowerCase(), filename)
    const find = name => {
        if (loader.entries.some(entry => entry.filename === name)) return name
        const lower = name?.toLowerCase()
        if (names.has(lower)) return names.get(lower)
        try { return names.get(decodeURIComponent(lower)) ?? name } catch { return name }
    }
    const cache = new Map()
    const resolve = name => {
        if (!cache.has(name)) cache.set(name, find(name))
        return cache.get(name)
    }
    return {
        entries: loader.entries,
        loadText: name => loader.loadText(resolve(name)),
        loadBlob: (name, type) => loader.loadBlob(resolve(name), type),
        getSize: name => loader.getSize(resolve(name)),
    }
}

export const openBook = async (file, path) => {
    const ext = extOf(path)
    if (!file.size) throw Object.assign(new Error('empty file'), { code: 'empty' })
    if (await isZip(file)) {
        const loader = forgiving(await makeZipLoader(file))
        if (ext === 'cbz') return makeComicBook(loader, file)
        const fb2 = loader.entries.find(entry => /\.fb2$/i.test(entry.filename))
        if (fb2) return makeFB2(await loader.loadBlob(fb2.filename))
        if (isDocx(loader)) return makeDocx(loader, parseFileName(path))
        const book = await new EPUB(loader).init()
        if (await isProtected(loader)) throw Object.assign(new Error('protected'), { code: 'drm' })
        return book
    }
    if (await isMOBI(file)) return openMobi(file)
    if (isOldOffice(new Uint8Array(await file.slice(0, 8).arrayBuffer()))) return makeDoc(await file.arrayBuffer(), parseFileName(path))
    if (ext === 'fb2') return makeFB2(file)
    if (ext === 'txt') return makeTextBook(file, path)
    throw Object.assign(new Error('unsupported'), { code: 'unsupported' })
}

/** Only the name in it: a long document takes a while to read whole. */
export const readWordAuthor = async file => await isZip(file) ? authorOf(await makeZipLoader(file)) : ''

const openMobi = async file => {
    // offset 12 of record 0 holds the encryption type; 0 means unprotected
    const head = new DataView(await file.slice(0, 90).arrayBuffer())
    const record = head.getUint32(78)
    const encryption = new DataView(await file.slice(record + 12, record + 14).arrayBuffer()).getUint16(0)
    if (encryption) throw Object.assign(new Error('protected'), { code: 'drm' })
    return new MOBI({ unzlib: unzlibSync }).open(file)
}

const isProtected = async loader => {
    const xml = await loader.loadText('META-INF/encryption.xml')
    // font obfuscation is harmless; anything else is copy protection
    if (!xml) return false
    const algorithms = [...xml.matchAll(/EncryptionMethod[^>]*Algorithm="([^"]+)"/g)].map(m => m[1])
    return algorithms.some(a => !/embedding|obfuscation|FontMangling/i.test(a))
}

const flat = value => {
    if (value == null) return ''
    if (typeof value === 'string') return value
    if (Array.isArray(value)) return value.map(flat).filter(Boolean).join('、')
    if (value.name) return flat(value.name)
    return value['zh-Hant'] ?? value['zh-TW'] ?? value.zh ?? value.en ?? Object.values(value)[0] ?? ''
}
export const readMetadata = book => {
    const { title, author, language } = book.metadata ?? {}
    return {
        title: flat(title).trim(), author: flat(author).trim(),
        language: Array.isArray(language) ? language[0] : language,
    }
}
