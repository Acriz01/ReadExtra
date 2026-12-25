// Choosing where the books are.
import { t } from '../i18n/index.js'
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { baseName } from '../library/files.js'
import { button, h, sheet, toast } from './dom.js'
import { icon } from './icons.js'

const report = result => {
    if (!result) return
    toast(result.added ? t('refresh.added', { n: result.added }) : t('folder.nobooks'))
}
export const addFolders = async (paths, onAdded) => {
    paths ??= platform.pickFolders ? await platform.pickFolders(t('folder.choose')) : await browse()
    if (!paths?.length) return
    if (paths.every(path => store.folders.includes(path))) {
        // choosing a hidden folder again means that it should be seen again
        const hidden = paths.filter(path => store.hidden.includes(path))
        for (const path of hidden) store.hideFolder(path, false)
        return hidden.length ? onAdded?.() : toast(t('folder.already'))
    }
    // the lists already show the folder while it is still being read
    const job = store.addFolders(paths)
    onAdded?.()
    report(await job)
}

/** Android has no folder dialog that gives real paths, so the app brings its own. */
const browse = () => new Promise(resolve => {
    const body = h('div.browse')
    let here = null, done = false
    const use = h('button.btn.primary', { type: 'button', onClick: () => { done = true; dialog.close(); resolve([here]) } })
    const show = async path => {
        const { folders, parent, books, path: real, kind } = await platform.listFolders(path)
        const storage = { phone: t('folder.phone'), card: t('folder.card') }
        here = real
        use.disabled = !real
        use.textContent = real ? t('folder.use', { name: storage[kind] || baseName(real) || real }) : t('folder.choose')
        body.replaceChildren(...[
            real ? h('p.path', {}, real) : h('p.hint', {}, t('folder.where')),
            h('div.menu-list', {},
                real && h('button.menu-item', { type: 'button', onClick: () => show(parent) }, icon('back'), h('span', {}, t('up'))),
                folders.map(f => h('button.menu-item', { type: 'button', onClick: () => show(f.path) }, icon('folder'), h('span', {}, storage[f.kind] || f.name || baseName(f.path)))),
                real && !folders.length && h('p.hint', {}, t('folder.leaf'))),
            real && books > 0 && h('p.hint', {}, t('folder.here', { n: books }))].filter(Boolean))
        body.parentElement.scrollTop = 0
    }
    const dialog = sheet(t('folder.choose'), body, { footer: use, onClose: () => { if (!done) resolve(null) } })
    show(null)
})

export const folderSettings = () => {
    const list = h('div.folder-list')
    // one folder alone needs no switch, unless it is hidden
    const several = () => store.folders.length > 1 || store.hidden.length > 0
    const shown = path => !store.hidden.includes(path)
    const draw = () => list.replaceChildren(...store.folders.map(path => h('div.folder-row', { className: `folder-row${shown(path) ? '' : ' off'}` }, icon('folder'), h('span', {}, path),
        several() && h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(shown(path)), title: t('folder.show'), 'aria-label': `${t('folder.show')}：${path}`, onClick: () => { store.hideFolder(path, shown(path)); draw() } }),
        button(null, t('folder.remove'), () => {
            const undo = store.removeFolder(path)
            draw()
            toast(t('folder.removed'), t('undo'), () => { undo(); draw() })
        }))), ...[several() && h('p.hint', {}, t('folder.show.hint')), button('plus', t('folder.add'), () => addFolders(null, draw))].filter(Boolean))
    draw()
    return list
}
