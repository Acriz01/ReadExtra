// Reads OPDS 1.x catalogues, the format that Calibre's content server speaks.
const TYPES = [
    [/epub/, 'epub'], [/pdf/, 'pdf'], [/mobi8|azw3/, 'azw3'], [/mobipocket|x-mobi/, 'mobi'], [/amazon\.ebook/, 'azw'],
    [/fictionbook/, 'fb2'], [/comicbook\+zip|x-cbz/, 'cbz'], [/^text\/plain/, 'txt'],
]
const headers = () => {
    const { user, password } = readextra.settings
    if (!user) return {}
    return { Authorization: 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`))) }
}
const all = (node, name) => node.children.filter(child => child.name === name)
const text = (node, name) => all(node, name)[0]?.text ?? ''

let searchLink = ''

const load = async (address, searching) => {
    const response = await readextra.fetch(address, { headers: headers() })
    // Calibre answers 404 when a search finds nothing
    if (searching && response.status === 404) return { entries: [] }
    if (response.status === 401) throw new Error('帳號或密碼不正確（Calibre 請改用「basic」驗證）')
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const feed = await readextra.parseXML(response.text())
    const at = href => new URL(href, address).href
    const links = all(feed, 'link').map(link => link.attributes)

    const search = links.find(link => link.rel === 'search')
    if (search?.type?.includes('atom')) searchLink = at(search.href).replace(/%7B/gi, '{').replace(/%7D/gi, '}')
    else if (search) {
        const described = await readextra.fetch(at(search.href), { headers: headers() })
        const url = described.ok && all(await readextra.parseXML(described.text()), 'Url').find(u => u.attributes.type?.includes('atom'))
        if (url) searchLink = new URL(url.attributes.template, address).href.replace(/%7B/gi, '{').replace(/%7D/gi, '}')
    }

    const entries = []
    for (const entry of all(feed, 'entry')) {
        const name = text(entry, 'title')
        const author = all(entry, 'author').map(a => text(a, 'name')).filter(Boolean).join('、')
        const own = all(entry, 'link').map(link => link.attributes)
        const books = own.filter(link => /opds-spec.org\/acquisition/.test(link.rel ?? ''))
        for (const link of books) {
            const ext = TYPES.find(([type]) => type.test(link.type ?? ''))?.[1]
            if (ext) entries.push({
                name, author, format: ext.toUpperCase(), filename: `${name}${author ? ' - ' + author : ''}.${ext}`,
                download: { url: at(link.href), headers: headers() },
            })
        }
        const folder = own.find(link => /atom\+xml/.test(link.type ?? '') && !/alternate|related/.test(link.rel ?? ''))
        if (!books.length && folder) entries.push({ name, path: at(folder.href) })
    }
    const next = links.find(link => link.rel === 'next')
    if (next) entries.push({ name: '下一頁…', path: at(next.href) })
    return { entries }
}

const start = () => {
    const { url } = readextra.settings
    if (!url) throw new Error('請先到外掛設定填寫網址')
    return url
}
readextra.sources.register({
    id: 'opds',
    name: 'Calibre',
    list: path => load(path || start()),
    async search(query) {
        if (!searchLink) await load(start())
        if (!searchLink) throw new Error('這個書庫不提供搜尋')
        return load(searchLink.replace(/\{searchTerms\??\}/, encodeURIComponent(query)).replace(/\{[^}]*\}/g, ''), true)
    },
})
