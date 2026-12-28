const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, powerSaveBlocker, protocol, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Backend, BOOK, awaitSignIn } = require('./backend.cjs')

const ORIGIN = 'readextra://app'
protocol.registerSchemesAsPrivileged([{
    scheme: 'readextra',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
}])

// Reading aloud must go on while the window is minimised or covered
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
// the app itself never goes online
app.commandLine.appendSwitch('disable-component-update')

if (process.env.READEXTRA_DATA) app.setPath('userData', process.env.READEXTRA_DATA)
app.setName('ReadExtra')

let win, backend, awake = null
const waiting = []
let pageReady = false

const bookArgument = argv => argv.slice(1).find(arg => BOOK.test(arg) && fs.existsSync(arg))
const openBook = file => {
    if (!file) return
    if (pageReady) win?.webContents.send('open-file', backend.stat(path.resolve(file)))
    else waiting.push(file)
}

if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', (_, argv) => {
    stay()
    if (win?.isMinimized()) win.restore()
    win?.focus()
    openBook(bookArgument(argv))
})
app.on('open-file', (event, file) => { event.preventDefault(); openBook(file) })

const windowFile = () => path.join(app.getPath('userData'), 'window.json')
const readWindow = () => {
    try { return JSON.parse(fs.readFileSync(windowFile(), 'utf8')) } catch { return {} }
}

// With backup or sync turned on, the window goes at once but the program stays
// a moment longer to send what was read last. Never longer than LEAVE_WITHIN.
const LEAVE_WITHIN = 8000
let holding = false, leaving = null
const closeNow = () => {
    if (!leaving) return
    clearTimeout(leaving)
    leaving = null
    holding = false
    win?.close()
}
/** Opened again in the meantime. */
const stay = () => {
    if (!leaving) return
    clearTimeout(leaving)
    leaving = null
    win?.show()
}

const createWindow = () => {
    const saved = readWindow()
    win = new BrowserWindow({
        width: saved.width ?? 1240, height: saved.height ?? 820, x: saved.x, y: saved.y,
        minWidth: 420, minHeight: 480, show: false, autoHideMenuBar: true,
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#171c22' : '#f2f4f7',
        icon: path.join(__dirname, '..', 'assets', 'icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true,
            nodeIntegration: false, backgroundThrottling: false, spellcheck: false,
        },
    })
    if (saved.maximized) win.maximize()
    win.once('ready-to-show', () => win.show())
    win.on('close', event => {
        const { width, height, x, y } = win.getNormalBounds()
        if (win.isVisible()) try { fs.writeFileSync(windowFile(), JSON.stringify({ width, height, x, y, maximized: win.isMaximized() })) } catch { /* not worth stopping for */ }
        if (!holding) return
        event.preventDefault()
        if (leaving) return
        leaving = setTimeout(closeNow, LEAVE_WITHIN)
        win.hide()
        win.webContents.send('leaving')
    })
    win.on('focus', () => win.webContents.send('focus'))
    win.on('enter-full-screen', () => win.webContents.send('fullscreen', true))
    win.on('leave-full-screen', () => win.webContents.send('fullscreen', false))
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(ORIGIN)) event.preventDefault() })
    // the pages of a book load in frames of their own, which say nothing about the app
    win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => { if (isMainFrame && !isSameDocument) pageReady = holding = false })
    win.loadURL(ORIGIN + '/')
}

// ---- watching the book folders ------------------------------------------
let watchers = [], watchTimer
const watch = folders => {
    for (const watcher of watchers) watcher.close()
    watchers = []
    for (const folder of folders) {
        try {
            const watcher = fs.watch(folder, { recursive: true }, (_, name) => {
                // reading a book touches nothing; only book files and folders matter
                if (name && path.extname(name) && !BOOK.test(name)) return
                clearTimeout(watchTimer)
                watchTimer = setTimeout(() => win?.webContents.send('folders-changed'), 1200)
            })
            watcher.on('error', () => watcher.close())
            watchers.push(watcher)
        } catch { /* e.g. an unplugged disk; a refresh picks it up later */ }
    }
}

// the test programs stand in for Google and Mozilla on this computer
const isWeb = url => /^https?:\/\//i.test(url)

app.whenReady().then(() => {
    // no dictionary downloads: there is nothing to spell-check
    session.defaultSession.setSpellCheckerLanguages([])
    session.defaultSession.setSpellCheckerEnabled(false)
    backend = new Backend({
        dataDir: path.join(app.getPath('userData'), 'library'),
        appDir: path.join(__dirname, '..', 'app', 'dist'),
    })
    protocol.handle('readextra', async request => {
        const { status, headers, body } = await backend.handle(request.url)
        return new Response(body, { status, headers })
    })

    require('./updates.cjs').registerUpdates({ app, ipcMain, shell }, () => win)
    const mac = process.platform === 'darwin'
    Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([
        { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]) : null)

    // sync on purpose: the last page read must be on disk before the window closes
    ipcMain.on('save', (event, name, text) => {
        try { backend.saveSync(name, text); event.returnValue = true }
        catch (error) { event.returnValue = String(error) }
    })
    ipcMain.on('remove', (event, name) => { try { backend.remove(name) } catch { /* gone already */ } event.returnValue = true })
    ipcMain.handle('save-log', async (_, text) => {
        const file = path.join(app.getPath('downloads'), `ReadExtra-log-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.txt`)
        await fs.promises.writeFile(file, String(text))
        shell.showItemInFolder(file)
        return file
    })
    ipcMain.handle('save-cover', (_, id, data) => backend.saveCover(id, data))
    ipcMain.handle('delete-covers', (_, ids) => backend.deleteCovers(ids))
    ipcMain.handle('pick-folder', async (_, title) => {
        const { filePaths } = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'multiSelections'] })
        return filePaths
    })
    ipcMain.handle('copy', (_, text) => clipboard.writeText(String(text)))
    ipcMain.handle('pick-book', async (_, title) => {
        const extensions = ['epub', 'pdf', 'docx', 'doc', 'docm', 'txt', 'mobi', 'azw3', 'azw', 'prc', 'fb2', 'fbz', 'cbz']
        const { filePaths } = await dialog.showOpenDialog(win, { title, properties: ['openFile'], filters: [{ name: 'ReadExtra', extensions }] })
        return filePaths[0] ? backend.stat(filePaths[0]) : null
    })
    ipcMain.handle('pick-plugin', async (_, title) => {
        const { filePaths } = await dialog.showOpenDialog(win, {
            title, properties: ['openFile'], filters: [{ name: 'ReadExtra', extensions: ['zip', 'json'] }],
        })
        if (!filePaths[0]) return null
        return { name: path.basename(filePaths[0]), data: fs.readFileSync(filePaths[0]) }
    })
    ipcMain.handle('watch', (_, folders) => watch(folders))
    ipcMain.handle('show-in-folder', (_, file) => shell.showItemInFolder(file))
    ipcMain.handle('delete-files', (_, paths, forever) => backend.deleteFiles(paths, forever ? null : file => shell.trashItem(file)))
    ipcMain.handle('open-external', (_, url) => { if (isWeb(url)) return shell.openExternal(url) })
    ipcMain.handle('fullscreen', (_, value) => win.setFullScreen(value))
    ipcMain.handle('set-dark', (_, value) => { nativeTheme.themeSource = value })
    ipcMain.handle('keep-awake', (_, value) => {
        if (value && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
        else if (!value && awake !== null) { powerSaveBlocker.stop(awake); awake = null }
    })
    // network access: plugins, translation packs and the cloud copy, each only once somebody turned it on
    ipcMain.handle('request', async (_, { url, method = 'GET', headers = {}, body }) => {
        if (!isWeb(url)) throw new Error('only http and https addresses are allowed')
        const response = await net.fetch(url, { method, headers, body, credentials: 'omit', signal: AbortSignal.timeout(180000) })
        return {
            status: response.status, headers: Object.fromEntries(response.headers),
            data: new Uint8Array(await response.arrayBuffer()),
        }
    })
    ipcMain.handle('download', async (_, { url, headers = {}, folder, filename }) => {
        if (!isWeb(url)) throw new Error('only http and https addresses are allowed')
        const response = await net.fetch(url, { headers, credentials: 'omit' })
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return backend.store(folder, filename, response.body)
    })
    ipcMain.handle('fetch-to', async (event, { id, url, name }) => {
        if (!isWeb(url)) throw new Error('only http and https addresses are allowed')
        const response = await net.fetch(url, { credentials: 'omit' })
        if (!response.ok) throw new Error('HTTP ' + response.status)
        let last = 0
        return backend.fetchTo(name, response, (done, total) => {
            if (Date.now() - last < 120) return
            last = Date.now()
            if (!event.sender.isDestroyed()) event.sender.send('fetch-progress', { id, done, total })
        })
    })
    ipcMain.handle('write-data', (_, name, bytes) => backend.writeData(name, bytes))
    ipcMain.handle('cloud-list', (_, folder) => backend.cloudList(folder))
    ipcMain.handle('cloud-read', (_, folder, name) => backend.cloudRead(folder, name))
    ipcMain.handle('cloud-write', (_, folder, name, bytes) => backend.cloudWrite(folder, name, bytes))
    ipcMain.handle('cloud-remove', (_, folder, name) => backend.cloudRemove(folder, name))
    ipcMain.handle('sign-in', async (_, options) => {
        const result = await awaitSignIn(url => { if (isWeb(url)) shell.openExternal(url) }, options)
        win.show()
        win.focus()
        return result
    })
    ipcMain.handle('cancel-sign-in', () => { awaitSignIn.cancel?.() })
    ipcMain.on('hold-close', (_, value) => { holding = value })
    ipcMain.on('left', closeNow)
    ipcMain.on('ready', () => {
        pageReady = true
        for (const file of waiting.splice(0)) openBook(file)
    })

    waiting.push(...[bookArgument(process.argv)].filter(Boolean))
    createWindow()
    app.on('activate', () => { stay(); if (!BrowserWindow.getAllWindows().length) createWindow() })
})
app.on('window-all-closed', () => app.quit())
