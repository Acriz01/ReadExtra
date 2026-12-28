// The editor look uses the same routes, search field, books and commands as
// the library. Recent tabs are derived from reading history, never a second store.
import { t, language, listLanguages } from '../i18n/index.js'
import { store } from '../store.js'
import { h, iconButton } from './dom.js'
import { icon } from './icons.js'

export function activityRail(library, searching) {
    const action = (name, label, run, active) => iconButton(name, t(label), () => {
        library.closeDrawer()
        run()
    }, { 'aria-current': active ? 'page' : null })
    const route = (name, label, view) => action(name, label, () => library.go({ view }), !searching && library.route.view === view)
    return h('div.ide-rail', { role: 'group', 'aria-label': t('nav.browse') },
        route('all', 'nav.all', 'all'),
        !library.selected && action('search', 'search', () => library.focusSearch(), searching),
        route('folder', 'nav.folders', 'folders'),
        route('reading', 'nav.reading', 'reading'),
        route('heart', 'nav.favourites', 'favourites'),
        h('span'),
        action('palette', 'settings.style', () => library.openStyles()),
        action('settings', 'settings', () => library.openSettings()))
}

export function recentTabs(view, title, open) {
    const tabs = []
    for (const book of store.visible) {
        const { last, f } = store.state(book.id)
        if (!last || f >= .999 || (tabs.length === 3 && last <= tabs[2].last)) continue
        const index = tabs.findIndex(tab => tab.last < last)
        tabs.splice(index < 0 ? tabs.length : index, 0, { book, last, f })
        if (tabs.length > 3) tabs.pop()
    }
    const symbol = { search: 'search', favourites: 'heart', all: 'all', reading: 'reading', shelf: 'shelf' }[view] ?? 'folder'
    return h('div.ide-tabs', {},
        h('span.ide-active', {}, icon(symbol), h('span', {}, title)),
        tabs.map(({ book, f }) => h('button.ide-tab', {
            type: 'button', title: t('resume') + ' · ' + book.t, dataset: { id: book.id, format: book.f },
            onClick: event => open(book, event.currentTarget),
        }, icon('format'), h('span', {}, book.t), h('small', {}, Math.round((f || 0) * 100) + '%'))))
}

export function statusBar(title, count, library) {
    return h('div.ide-status', {},
        h('span.ide-remote', { 'aria-hidden': 'true' }, icon('left'), icon('right')),
        icon('folder'), h('span.ide-path', {}, title),
        h('span.ide-total', {}, count),
        h('button', { type: 'button', title: t('settings.language'), onClick: () => library.openLanguages() }, icon('globe'), listLanguages().find(({ code }) => code === language())?.name),
        iconButton('palette', t('settings.style'), () => library.openStyles()))
}
