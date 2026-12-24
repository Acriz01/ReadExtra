// Shows the folders of a WebDAV server and offers the books in them.
const BOOK = /\.(epub|pdf|txt|mobi|azw3?|prc|fb2|fb2\.zip|fbz|cbz)$/i

const authorization = () => {
    const { user, password } = readextra.settings
    if (!user) return {}
    const bytes = new TextEncoder().encode(`${user}:${password}`)
    return { Authorization: 'Basic ' + btoa(String.fromCharCode(...bytes)) }
}
const find = (node, name) => node.children.flatMap(child => child.name === name ? [child] : find(child, name))

readextra.sources.register({
    id: 'webdav',
    name: 'NAS',
    async list(path) {
        const { url } = readextra.settings
        if (!url) throw new Error('請先到外掛設定填寫網址')
        const address = path || url.replace(/\/*$/, '/')
        const response = await readextra.fetch(address, {
            method: 'PROPFIND',
            headers: { ...authorization(), Depth: '1', 'Content-Type': 'application/xml' },
            body: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><getcontentlength/></prop></propfind>',
        })
        if (response.status === 401) throw new Error('帳號或密碼不正確')
        if (response.status !== 207) throw new Error('HTTP ' + response.status)

        const here = decodeURIComponent(new URL(address).pathname).replace(/\/*$/, '/')
        const entries = []
        for (const item of find(await readextra.parseXML(response.text()), 'response')) {
            const target = new URL(find(item, 'href')[0].text, address)
            const pathname = decodeURIComponent(target.pathname)
            if (pathname.replace(/\/*$/, '/') === here) continue
            const name = pathname.replace(/\/*$/, '').split('/').pop()
            if (name.startsWith('.')) continue
            if (find(item, 'collection').length) entries.push({ name, path: target.href.replace(/\/*$/, '/') })
            else if (BOOK.test(name)) entries.push({
                name: name.replace(/\.[^.]+$/, ''), filename: name, format: name.split('.').pop().toUpperCase(),
                download: { url: target.href, headers: authorization() },
            })
        }
        entries.sort((a, b) => !!a.download - !!b.download || a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }))
        return { entries }
    },
})
