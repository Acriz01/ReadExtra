// Keep the existing portable distribution intact. Only a verified sibling
// installation created here may be relaunched. Never take paths or URLs from IPC.
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { promisify } = require('node:util')
const execFile = promisify(require('node:child_process').execFile)
const { API, headers, selectRelease } = require('./releases.cjs')

async function download(file, offer, signal, progress, request = fetch) {
    const res = await request(offer.url, { signal, headers: { 'User-Agent': 'ReadExtra-update' } })
    if (res.status !== 200 || !res.body || !res.url.startsWith('https://')) throw new Error('network')
    const hash = createHash('sha256')
    const output = await fs.open(file, 'wx')
    let done = 0, last = 0
    try {
        for await (const chunk of res.body) {
            signal.throwIfAborted()
            done += chunk.byteLength
            if (done > offer.size) throw new Error('verify')
            hash.update(chunk)
            await output.writeFile(chunk)
            if (Date.now() - last >= 160) { progress({ done }); last = Date.now() }
        }
        if (done !== offer.size || hash.digest('hex') !== offer.sha256) throw new Error('verify')
        await output.sync()
    } finally { await output.close() }
}

function validateList(names, folder) {
    const entries = names.split(/\r?\n/).filter(Boolean)
    if (!entries.length || entries.some(file => !file.startsWith(folder + '/') ||
        /[\\:\x00-\x1f]/.test(file) || file.split('/').some(p => p === '..' || p === '.'))) throw new Error('verify')
}

// Electron caches opened ASAR files. Read only the version entry through the
// ordinary filesystem and close its handle before moving a Windows directory.
async function checkVersion(archive, version) {
    const raw = process.versions.electron ? require('original-fs').promises : fs
    const handle = await raw.open(archive, 'r')
    const read = async (at, size) => {
        const bytes = Buffer.alloc(size)
        const result = await handle.read(bytes, 0, size, at)
        if (result.bytesRead !== size) throw new Error('verify')
        return bytes
    }
    try {
        const prefix = await read(0, 16)
        const length = prefix.readUInt32LE(12)
        if (length > 8 * 1024 * 1024 || prefix.readUInt32LE(0) !== 4) throw new Error('verify')
        const header = JSON.parse((await read(16, length)).toString('utf8'))
        const file = header.files?.app?.files?.dist?.files?.['version.txt']
        const offset = Number(file?.offset)
        if (!file || !Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(file.size) || file.size < 1 || file.size > 64 ||
            (await read(8 + prefix.readUInt32LE(4) + offset, file.size)).toString().trim() !== version) throw new Error('verify')
    } finally { await handle.close() }
}

async function ensureNew(target) {
    try { await fs.lstat(target); throw new Error('exists') }
    catch (e) { if (e.code !== 'ENOENT') throw e }
}

async function prepare(offer, parent, signal, progress) {
    const win = process.platform === 'win32'
    const folder = 'ReadExtra-' + offer.version + (win ? '-win' : '-mac')
    const target = path.join(parent, folder)
    await ensureNew(target)
    const work = await fs.mkdtemp(path.join(parent, 'ReadExtra-update-'))
    const file = path.join(work, offer.name)
    const tar = win ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar'
    const opts = { windowsHide: true, timeout: 180000, maxBuffer: 4 * 1024 * 1024, signal }
    try {
        await download(file, offer, signal, progress)
        progress({ stage: 'unpack' })
        const { stdout } = await execFile(tar, ['-tf', file], opts)
        validateList(stdout, folder)
        await execFile(tar, ['-xf', file, '-C', work], opts)
        const relative = win ? 'ReadExtra.exe' : 'ReadExtra.app/Contents/MacOS/ReadExtra'
        const from = path.join(work, folder)
        const exe = path.join(from, relative)
        if (!(await fs.lstat(from)).isDirectory() || !(await fs.lstat(exe)).isFile() ||
            !(await fs.realpath(exe)).startsWith(await fs.realpath(from) + path.sep)) throw new Error('verify')
        const resources = path.join(from, win ? 'resources' : 'ReadExtra.app/Contents/Resources')
        await checkVersion(path.join(resources, 'app.asar'), offer.version)
        signal.throwIfAborted()
        await ensureNew(target)
        await fs.rename(from, target)
        return path.join(target, relative)
    } finally { await fs.rm(work, { recursive: true, force: true }).catch(() => {}) }
}

function registerUpdates({ app, ipcMain, shell }, getWindow) {
    let offer, running, ready
    const trusted = event => {
        const win = getWindow()
        return win && !win.isDestroyed() && event.senderFrame === win.webContents.mainFrame &&
            event.senderFrame?.url.startsWith('readextra://app/')
    }
    ipcMain.handle('update-check', async event => {
        if (!trusted(event) || running) throw new Error('busy')
        if (ready) return { ...offer, ready: true, path: ready }
        offer = null
        const response = await fetch(API, { headers: { ...headers, 'User-Agent': 'ReadExtra-update' }, redirect: 'error', signal: AbortSignal.timeout(20000) })
        if (!response.ok) throw new Error([403, 429].includes(response.status) ? 'limit' : 'network')
        offer = selectRelease(await response.json(), app.getVersion(), process.platform)
        return offer
    })
    ipcMain.handle('update-install', async (event, version) => {
        if (!trusted(event) || running || ready || !offer || offer.version !== version || !app.isPackaged)
            throw new Error('install')
        const current = path.dirname(process.execPath)
        const container = process.platform === 'win32' ? current : path.resolve(current, '../../..')
        // A Mac user can also move just the .app into Applications.
        const parent = process.platform === 'darwin' && !/^ReadExtra-.*-mac$/.test(path.basename(container))
            ? container : path.dirname(container)
        const controller = running = new AbortController()
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60 * 1000)])
        const progress = data => { if (!event.sender.isDestroyed()) event.sender.send('update-progress', data) }
        try {
            ready = await prepare(offer, parent, signal, progress)
            return { path: ready }
        } finally { running = null }
    })
    ipcMain.on('update-cancel', event => { if (trusted(event)) running?.abort() })
    ipcMain.on('update-restart', event => {
        if (!trusted(event) || !ready) return
        app.relaunch({ execPath: ready, args: [] })
        app.quit()
    })
    ipcMain.on('update-show', event => { if (trusted(event) && ready) shell.showItemInFolder(ready) })
    app.on('before-quit', () => running?.abort())
}
module.exports = { registerUpdates, download, validateList, prepare }

