// File access for the desktop app. Plain Node, no Electron, so the same code
// also serves the automated tests.
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { Readable } = require('node:stream')

const BOOK = /\.(epub|pdf|txt|mobi|azw3?|prc|fb2|fb2\.zip|fbz|cbz|docx|docm|doc)$/i
const SKIP = new Set(['$recycle.bin', 'system volume information', 'node_modules', '__macosx'])
const MIME = {
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', webp: 'image/webp', wasm: 'application/wasm', bcmap: 'application/octet-stream',
}
// Nothing may be loaded from the internet and scripts inside books never run.
const CSP = [
    "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' blob: data:", "img-src 'self' blob: data:", "font-src 'self' blob: data:",
    "media-src 'self' blob: data:", "connect-src 'self' blob: data:", "frame-src 'self' blob: data:",
    "object-src 'none'", "form-action 'none'", "base-uri 'none'",
].join('; ')

const safeName = name => {
    if (!/^[\w.-]+$/.test(name) || name.includes('..')) throw new Error('bad name')
    return name
}

// translation packs and similar big files next to the library
const dataName = name => {
    if (!/^mt-[\w.-]+$/.test(name)) throw new Error('bad name')
    return safeName(name)
}
const cloudName = name => {
    if (!/^readextra-[\w.-]+$/.test(name)) throw new Error('bad name')
    return safeName(name)
}

/**
 * Waits for the browser to come back from a sign-in page. Only this computer
 * can reach the address, it answers once and closes after five minutes.
 */
const awaitSignIn = (open, { url, state, done }) => new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
        const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
        if (pathname !== '/' || searchParams.get('state') !== state) { response.writeHead(404).end(); return }
        const text = String(done).replace(/[<&]/g, c => ({ '<': '&lt;', '&': '&amp;' })[c])
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
            .end(`<!doctype html><meta name="viewport" content="width=device-width"><title>ReadExtra</title><body style="font:18px sans-serif;margin:20vh auto;max-width:24em;padding:1em">${text}`)
        finish(() => resolve({ redirect, code: searchParams.get('code'), error: searchParams.get('error') }))
    })
    let redirect
    const finish = run => { clearTimeout(timer); server.close(); server.closeAllConnections?.(); run() }
    const timer = setTimeout(() => finish(() => reject(new Error('timeout'))), 300000)
    server.on('error', error => finish(() => reject(error)))
    server.listen(0, '127.0.0.1', () => {
        redirect = `http://127.0.0.1:${server.address().port}`
        open(url.replace('{redirect}', encodeURIComponent(redirect)))
    })
    awaitSignIn.cancel = () => finish(() => reject(new Error('cancelled')))
})

class Backend {
    constructor({ dataDir, appDir }) {
        this.dataDir = dataDir
        this.appDir = appDir
        this.coverDir = path.join(dataDir, 'covers')
        fs.mkdirSync(this.coverDir, { recursive: true })
    }

    async scan(folders) {
        const files = new Map()
        const roots = []
        for (const folder of folders) {
            const unreadable = []
            let ok = true
            try {
                await this.#walk(folder, files, 0, unreadable)
            } catch { ok = false }
            roots.push({ path: folder, ok, unreadable })
        }
        return { roots, files: [...files.values()] }
    }

    async #walk(dir, files, depth, unreadable) {
        const entries = await fsp.readdir(dir, { withFileTypes: true })
        const jobs = []
        for (const entry of entries) {
            const { name } = entry
            if (name.startsWith('.') || name.startsWith('~$')) continue
            const full = path.join(dir, name)
            if (entry.isDirectory()) {
                if (depth < 24 && !SKIP.has(name.toLowerCase()))
                    jobs.push(this.#walk(full, files, depth + 1, unreadable).catch(() => unreadable.push(full)))
            } else if (BOOK.test(name) && !name.startsWith('~$')) { // Word keeps such a file beside one that is open
                jobs.push(fsp.stat(full).then(stat => {
                    if (stat.isFile()) files.set(full, { p: full, s: stat.size, m: Math.round(stat.mtimeMs) })
                }).catch(() => unreadable.push(full)))
            }
        }
        await Promise.all(jobs)
    }

    async load(name) {
        try { return await fsp.readFile(path.join(this.dataDir, safeName(name)), 'utf8') }
        catch { return null }
    }
    // written to a side file first, so a crash can never leave half a library
    saveSync(name, text) {
        const target = path.join(this.dataDir, safeName(name))
        fs.writeFileSync(target + '.tmp', text)
        fs.renameSync(target + '.tmp', target)
    }
    remove(name) { fs.rmSync(path.join(this.dataDir, safeName(name)), { force: true }) }
    saveCover(id, base64) { fs.writeFileSync(path.join(this.coverDir, safeName(id) + '.jpg'), Buffer.from(base64, 'base64')) }
    deleteCovers(ids) { for (const id of ids) fs.rmSync(path.join(this.coverDir, safeName(id) + '.jpg'), { force: true }) }

    // ---- big files the app downloads for itself
    async fetchTo(name, response, onProgress = () => {}) {
        const target = path.join(this.dataDir, dataName(name)), part = target + '.part'
        const total = Number(response.headers.get('content-length')) || 0
        let done = 0
        try {
            await fsp.writeFile(part, (async function * () {
                for await (const chunk of response.body) { yield chunk; done += chunk.length; onProgress(done, total) }
            })())
            await fsp.rename(part, target)
        } catch (error) { await fsp.rm(part, { force: true }); throw error }
        return done
    }
    async writeData(name, bytes) { await fsp.writeFile(path.join(this.dataDir, dataName(name)), bytes) }

    // ---- a folder that a cloud program keeps in step (Google Drive, OneDrive …)
    async cloudList(folder) {
        const names = (await fsp.readdir(folder)).filter(name => /^readextra-[\w.-]+$/.test(name))
        return Promise.all(names.map(async name => ({ name, time: Math.round((await fsp.stat(path.join(folder, name))).mtimeMs) })))
    }
    async cloudRead(folder, name) { return fsp.readFile(path.join(folder, cloudName(name))) }
    async cloudWrite(folder, name, bytes) {
        const target = path.join(folder, cloudName(name))
        await fsp.writeFile(target + '.tmp', bytes)
        await fsp.rename(target + '.tmp', target)
    }
    async cloudRemove(folder, name) { await fsp.rm(path.join(folder, cloudName(name)), { force: true }) }

    stat(file) {
        const stat = fs.statSync(file)
        return { p: file, s: stat.size, m: Math.round(stat.mtimeMs) }
    }

    /**
     * Deletes book files, or hands them to `trash`. Only when the switch in the
     * settings is on, and only books inside the folders of the library.
     */
    async deleteFiles(paths, trash) {
        const read = async name => JSON.parse(await this.load(name) ?? '{}')
        if ((await read('settings.json')).deleteFiles !== true) throw new Error('deleting files is turned off')
        const folders = ((await read('library.json')).folders ?? []).map(folder => path.resolve(folder))
        const deleted = [], failed = []
        for (const given of paths) {
            const file = path.resolve(given)
            const inside = folders.some(folder => { const way = path.relative(folder, file); return way && !way.startsWith('..') && !path.isAbsolute(way) })
            const stat = await fsp.lstat(file).catch(() => null)
            if (!inside || !BOOK.test(file) || !stat?.isFile()) { failed.push({ p: given, reason: 'refused' }); continue }
            try {
                if (trash) await trash(file)
                else await fsp.rm(file)
                deleted.push(given)
            } catch (error) { failed.push({ p: given, reason: trash ? 'trash' : String(error.message ?? error) }) }
        }
        return { deleted, failed }
    }

    /** Stores a downloaded book without ever overwriting an existing file. */
    async store(folder, filename, stream) {
        const clean = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'book'
        if (!BOOK.test(clean)) throw new Error('unsupported file type')
        await fsp.mkdir(folder, { recursive: true })
        const ext = path.extname(clean), stem = clean.slice(0, -ext.length)
        let target = path.join(folder, clean)
        for (let i = 2; fs.existsSync(target); i++) target = path.join(folder, `${stem} (${i})${ext}`)
        const part = target + '.part'
        try {
            await fsp.writeFile(part, stream)
            await fsp.rename(part, target)
        } catch (error) {
            await fsp.rm(part, { force: true })
            throw error
        }
        return target
    }

    /** GET requests from the page. Returns { status, headers, body }. */
    async handle(url) {
        const { pathname, searchParams: q } = new URL(url)
        const json = value => ({
            status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
            body: Buffer.from(JSON.stringify(value)),
        })
        const missing = { status: 404, headers: { 'content-type': 'text/plain' }, body: Buffer.from('not found') }
        try {
            if (pathname === '/~scan') return json(await this.scan(JSON.parse(q.get('roots'))))
            if (pathname === '/~load') return json(await this.load(q.get('n')))
            if (pathname === '/~stat') return json(this.stat(q.get('p')))
            if (pathname === '/~file') {
                const file = q.get('p')
                if (!BOOK.test(file)) return missing
                const { size } = await fsp.stat(file)
                const start = Number(q.get('a') ?? 0)
                const end = Math.min(size, Number(q.get('b') ?? size))
                return {
                    status: 200,
                    headers: { 'content-type': 'application/octet-stream', 'content-length': String(Math.max(0, end - start)), 'cache-control': 'no-store' },
                    body: end > start ? Readable.toWeb(fs.createReadStream(file, { start, end: end - 1 })) : Buffer.alloc(0),
                }
            }
            if (pathname === '/~data') return {
                status: 200, headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
                body: await fsp.readFile(path.join(this.dataDir, dataName(q.get('n')))),
            }
            if (pathname === '/~cover') return {
                status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000' },
                body: await fsp.readFile(path.join(this.coverDir, safeName(q.get('id')) + '.jpg')),
            }
            const file = path.normalize(path.join(this.appDir, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)))
            if (!file.startsWith(this.appDir + path.sep)) return missing
            return {
                status: 200,
                headers: {
                    'content-type': MIME[path.extname(file).slice(1)] ?? 'application/octet-stream',
                    'content-security-policy': CSP, 'cache-control': 'no-cache',
                },
                body: await fsp.readFile(file),
            }
        } catch { return missing }
    }
}

module.exports = { Backend, BOOK, CSP, awaitSignIn }
