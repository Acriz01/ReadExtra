// Books that live elsewhere (NAS, Calibre…), offered by a plugin. A book taken
// from there is saved into the first book folder and is then a normal book.
import { t } from '../i18n/index.js'
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { button, h, sheet, toast } from './dom.js'
import { icon } from './icons.js'

export const openSource = (source, openBook) => {
    const list = h('div.source-list')
    const trail = []
    let run = 0
    const show = async load => {
        const mine = ++run
        list.replaceChildren(h('p.hint', {}, t('loading')))
        let entries
        try { ({ entries } = await load()) }
        catch (error) { if (mine === run) list.replaceChildren(h('p.error', {}, t('source.error', { e: error.message }))); return }
        if (mine !== run) return
        list.replaceChildren(...[
            trail.length > 1 && h('button.row', { type: 'button', onClick: () => { trail.pop(); show(trail.at(-1)) } }, icon('back'), h('span', {}, t('up'))),
            ...entries.map(entry => entry.download ? bookRow(entry) : h('button.row', {
                type: 'button', onClick: () => { const next = () => source.list(entry.path); trail.push(next); show(next) },
            }, icon('folder'), h('span', {}, entry.name))),
            !entries.length && h('p.hint', {}, t('source.empty')),
        ].filter(Boolean))
        list.scrollTop = 0
    }
    const bookRow = entry => {
        const action = button('download', t('source.download'), async () => {
            action.disabled = true
            action.lastChild.textContent = t('source.downloading')
            try {
                const [root] = [...store.shownFolders, ...store.folders]
                const path = await platform.download({
                    url: entry.download.url, headers: entry.download.headers ?? {}, filename: entry.filename ?? entry.name,
                    folder: root.replace(/[\\/]+$/, '') + (root.includes('\\') ? '\\' : '/') + 'ReadExtra',
                })
                await store.refresh()
                const book = store.byPath(path)
                action.replaceWith(book ? button('reading', t('book.open'), () => { dialog.close(); openBook(book) }, { className: 'primary' }) : h('span.hint', {}, t('source.done')))
            } catch (error) {
                toast(t('source.error', { e: error.message }))
                action.disabled = false
                action.lastChild.textContent = t('source.download')
            }
        })
        return h('div.row.book-row', {}, icon('format'), h('span', {}, entry.name, h('small', {}, [entry.author, entry.format].filter(Boolean).join('　'))), action)
    }
    const search = source.search && h('form.search-form', { onSubmit: e => {
        e.preventDefault()
        const query = e.target.elements[0].value.trim()
        const next = () => query ? source.search(query) : source.list('')
        trail.push(next)
        show(next)
    } }, h('input.field', { type: 'search', placeholder: t('search.word') }), h('button.btn.primary', { type: 'submit' }, t('search')))
    const dialog = sheet(source.name, h('div', {}, search, list), { wide: true })
    if (!store.folders.length) return list.replaceChildren(h('p.hint', {}, t('source.nofolder')))
    const first = () => source.list('')
    trail.push(first)
    show(first)
}
