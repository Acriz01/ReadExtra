// Path and file name helpers that work for both Windows and POSIX paths.
export const FORMATS = {
    epub: 'EPUB', pdf: 'PDF', txt: 'TXT', mobi: 'MOBI', azw: 'AZW', azw3: 'AZW3',
    prc: 'MOBI', fb2: 'FB2', fbz: 'FB2', cbz: 'CBZ',
    docx: 'WORD', docm: 'WORD', doc: 'WORD',
}
export const EXTENSIONS = Object.keys(FORMATS)

export const baseName = path => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
export const dirName = path => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))
export const extOf = path => {
    const name = baseName(path)
    if (/\.fb2\.zip$/i.test(name)) return 'fbz'
    const dot = name.lastIndexOf('.')
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}
export const stem = path => baseName(path).replace(/(\.fb2\.zip|\.[^.]+)$/i, '')
export const isInside = (path, folder) => {
    const root = folder.replace(/[\\/]+$/, '')
    return path.startsWith(root + '/') || path.startsWith(root + '\\')
}

const clean = s => s.replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').trim()

// names of download sites that end up in file names and titles
const SITE = /[\s_-]*[([（【](?:[^()[\]（）【】]*\b(?:z-?lib(?:rary)?|1lib|b-ok|libgen|singlelogin|anna.?s.?archive)\b[^()[\]（）【】]*|\s*(?:www\.)?[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|cc|cn|tw|me|sk|info|xyz|top|vip)(?:\s*,\s*[\w.-]+)*\s*)[)\]）】]|[\s_-]+(?:z-?lib(?:rary)?(?:\.\w+)?|anna[’'_]?s archive)\s*$/gi
export const withoutSite = name => name.replace(SITE, '').trim()

/** Title and author as far as a file name gives them away. */
export const parseFileName = path => {
    const full = stem(path), name = withoutSite(full) || full
    if (name !== full) {
        // these sites write "Title (Author) (site)" or "Title -- Author -- … -- site"
        const [title, author] = name.split(' -- ')
        if (author) return { title: clean(title), author: clean(author.replace(/;\s*/g, '、')) }
        const signed = name.match(/^(.+?)\s*[(（]([^()（）]{1,80})[)）]$/)
        if (signed) return { title: clean(signed[1]), author: clean(signed[2].replace(/\s*[,，;]\s*/g, '、')) }
    }
    const label = name.match(/作者\s*[：:＿_ ]\s*([^\]】)）]+)/)
    const quoted = name.match(/《([^》]+)》\s*(.*)/)
    if (quoted) {
        const rest = quoted[2].replace(/^[\s\-_—·by]+/i, '').replace(/^[[【(（]|[\]】)）]$/g, '').trim()
        const author = label?.[1] ?? (rest && rest.length <= 12 && !/[\d第卷部集完全]/.test(rest) ? rest : '')
        return { title: clean(quoted[1]), author: clean(author) }
    }
    if (label) return {
        title: clean(name.slice(0, label.index).replace(/[\s\-_—[【(（]+$/, '')) || clean(name),
        author: clean(label[1]),
    }
    return { title: clean(name), author: '' }
}
