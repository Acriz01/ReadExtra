import { setLanguage, t } from './i18n/index.js'
import { platform } from './platform/index.js'
import { store } from './store.js'
import { Indexer } from './library/metadata.js'
import { EXTENSIONS, FORMATS, extOf, parseFileName } from './library/files.js'
import { plugins } from './plugins/host.js'
import { packs } from './translate/packs.js'
import { cloud } from './cloud/index.js'
import { openCloud, cloudError } from './ui/cloud.js'
import { translateHere } from './translate/engine.js'
import { openingEffect } from './ui/open-effect.js'
import { themeOf } from './ui/reflow.js'
import { closeTopLayer, copyText, h, sheet, toast } from './ui/dom.js'
import { LibraryView } from './ui/library.js'
import { Reader } from './ui/reader.js'
import { showLandscape } from './ui/landscape.js'
import { applyAppearance, openAdvanced, openLanguages, openLog, openPacks, openPlugins, openSettings, openStyles, STYLES } from './ui/settings.js'
import { help, openHelp } from './ui/help.js'
import { openSource } from './ui/source.js'
import { addFolders } from './ui/folders.js'
import { startLog } from './log.js'
import version from '../../package.json'

// toolbars lie over the page on touch devices and in very small windows
const root = document.documentElement
const measure = () => root.classList.toggle('compact', platform.kind === 'android' || innerWidth < 700)
root.dataset.platform = platform.kind
measure()
addEventListener('resize', measure)

const start = async () => {
    await startLog(version.version)
    await store.init()
    setLanguage(store.settings.language)
    applyAppearance()
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyAppearance(); library.field.redraw() })

    let last = 0
    const reader = new Reader({ onClose: () => {
        library.hidden = library.field.resting = false
        library.el.classList.remove('behind')
        library.render()
        // books may have come or gone while reading
        refresh()
        cloud.soon()
    } })
    const openBook = async (book, options) => {
        const effect = openingEffect(library.coverOnScreen(book.id), themeOf(store.settings.reader).bg)
        library.hidden = library.field.resting = true
        // the book is read in while its cover opens
        if (effect) reader.el.classList.add('arriving')
        reader.open(book, options)
        await effect?.done
        reader.el.classList.remove('arriving')
        if (reader.isOpen) library.el.classList.add('behind')
        effect?.leave()
    }
    const indexer = new Indexer(store, () => reader.isOpen)
    const localise = () => { library.localise(); reader.localise() }
    const look = () => { library.render(); library.field.redraw() }
    const settings = () => openSettings({ version: version.version, onLanguage: localise })
    Object.assign(help.places, { settings, advanced: openAdvanced, packs: openPacks, cloud: openCloud, plugins: openPlugins, log: openLog, styles: () => openStyles(look), languages: () => openLanguages(localise) })
    const library = new LibraryView({
        openBook, openSource: source => openSource(source, openBook),
        openSettings: () => settings(), openStyles: () => openStyles(look), openLanguages: () => openLanguages(localise),
        sources: () => plugins.sources(), commands: () => plugins.commands(),
        onShown: ids => indexer.prioritise(ids), onRestore: () => indexer.start(),
    })
    document.body.replaceChildren(library.el, reader.el)
    showLandscape(library.el)
    library.render()

    // a language pack may be the chosen language, so plugins come first
    await Promise.all([plugins.init(), packs.init(), cloud.init()])
    if (plugins.installed.length) { setLanguage(store.settings.language); localise() }
    plugins.addEventListener('change', () => { setLanguage(store.settings.language); localise() })

    // the Android shell leaves a note when it crashed
    if (platform.kind === 'android') {
        const crash = await platform.load('crash.json').catch(() => null)
        if (crash) {
            platform.remove('crash.json')
            sheet(t('crash.title'), h('div', {}, h('p', {}, t('crash.text')), h('pre.crash', {}, crash)), {
                footer: h('button.btn.primary', { type: 'button', onClick: () => copyText(crash) }, t('copy')),
            })
        }
    }

    // ---- the library follows the folders by itself
    const refresh = async () => {
        if (!store.folders.length || Date.now() - last < 1500) return
        last = Date.now()
        await library.refresh(true)
        indexer.start()
    }
    store.addEventListener('scan', ({ detail }) => { if (!detail) indexer.start() })
    platform.watch(store.folders)
    platform.onFoldersChanged(() => { last = 0; refresh() })
    platform.onResume(() => {
        if (library.el.classList.contains('first-run')) library.render()
        if (!reader.isOpen) refresh()
        cloud.returned()
    })
    indexer.start()
    refresh().then(() => cloud.soon(1500))

    // ---- backup and sync, when they are turned on
    cloud.openBook = () => reader.isOpen && !reader.transient ? reader.book.id : null
    cloud.addEventListener('changed', () => indexer.start())
    // closing the program right after reading must not lose the last pages for the other devices
    const hold = () => platform.holdClose(cloud.ready)
    cloud.addEventListener('change', hold)
    hold()
    platform.onLeave(() => cloud.leave())
    document.addEventListener('visibilitychange', () => { if (document.hidden) cloud.leave() })
    cloud.addEventListener('expired', () => toast(cloudError({ code: 'expired' }), t('settings'), openCloud))
    cloud.addEventListener('elsewhere', ({ detail }) => toast(t('cloud.elsewhere', { p: Math.round((detail.f ?? 0) * 100) }), t('cloud.elsewhere.go'), () => reader.goTo(detail.at)))
    for (const name of ['books', 'book']) store.addEventListener(name, () => { if (!cloud.busy) cloud.soon(20000) })
    setInterval(() => { if (reader.isOpen && !document.hidden) cloud.soon(0) }, 600000)

    // ---- "open with ReadExtra", or a file dropped on the window
    const openPath = async ({ p, s, m }) => {
        const known = store.byPath(p)
        if (known) return openBook(known)
        if (!EXTENSIONS.includes(extOf(p))) return toast(t('error.unsupported'))
        const { title, author } = parseFileName(p)
        let id = 7
        for (const ch of p) id = (id * 31 + ch.charCodeAt(0)) >>> 0
        openBook({ id: 'x' + id.toString(36), p, s, m, f: FORMATS[extOf(p)], t: title, a: author }, { transient: true })
    }
    platform.onOpenFile(openPath)
    library.openFile = async () => { const file = await platform.pickBook(t('file.open')).catch(() => null); if (file) openPath(file) }
    if (platform.pathOf) {
        addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() })
        addEventListener('drop', async e => {
            if (!e.dataTransfer.files.length) return
            e.preventDefault()
            const items = [...e.dataTransfer.items].map(item => ({ entry: item.webkitGetAsEntry(), path: platform.pathOf(item.getAsFile()) }))
            const folders = items.filter(item => item.entry?.isDirectory).map(item => item.path)
            if (folders.length) return addFolders(folders)
            openPath(await platform.stat(items[0].path))
        })
    }

    // ---- back, Escape, shortcuts
    const back = () => closeTopLayer() || reader.up() || library.up()
    platform.onBack(back)
    platform.onInsets(({ top, bottom, left, right, cutTop, cutLeft, cutRight }) => {
        const { style } = document.documentElement
        for (const [name, value] of Object.entries({ top, bottom, left, right, 'cut-top': cutTop, 'cut-left': cutLeft, 'cut-right': cutRight })) style.setProperty(`--inset-${name}`, value + 'px')
    })
    addEventListener('keydown', e => {
        if (e.key === 'Escape' && !e.defaultPrevented && (closeTopLayer() || !reader.isOpen && library.up())) e.preventDefault()
        if (e.key === 'F1') { e.preventDefault(); if (!document.querySelector('.help')) openHelp() }
        if (reader.isOpen || document.querySelector('.scrim')) return
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); library.focusSearch() }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); library.openFile() }
        if (e.key === 'F5' || (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') { e.preventDefault(); library.refresh() }
    }, true)
    addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea, .textLayer')) e.preventDefault() })
    platform.ready()
    globalThis.readextra = { styles: STYLES, store, reader, library, plugins, packs, cloud, translateHere, look: (style, appearance = store.settings.appearance) => { store.set({ style, appearance }); applyAppearance(); look() } }
}

start().catch(error => {
    console.error(error)
    document.body.replaceChildren(h('div.message', {}, h('h1', {}, 'ReadExtra'), h('p', {}, String(error?.message ?? error))))
})
