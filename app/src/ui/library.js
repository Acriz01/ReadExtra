// The library: side list, search field and the books themselves.
import { t, language } from '../i18n/index.js'
import { store } from '../store.js'
import { platform } from '../platform/index.js'
import { filterBooks, searchBooks, searchFolders } from '../library/search.js'
import { baseName, dirName, isInside } from '../library/files.js'
import { ask, button, confirmSheet, h, iconButton, menu, narrow, pushLayer, sheet, toast } from './dom.js'
import { DotField, dotText } from './dots.js'
import { openHelp } from './help.js'
import { icon } from './icons.js'
import { cover } from './cover.js'
import { colourPicker } from './colour-picker.js'
import { addFolders } from './folders.js'
import { activityRail, recentTabs, statusBar } from './ide.js'
import { editBook } from './edit-book.js'

// the figures are made of dots where the style is
const dotted = () => ['glass', 'dots', 'classicmac', 'pcb'].includes(store.settings.style)
const percent = f => `${Math.max(1, Math.min(100, Math.round(f * 100)))}%`
/** A clear strip over the cover: how far the book has been read. */
const readBar = f => h('div.read-bar', { role: 'progressbar', style: { '--fraction': Math.max(0, Math.min(1, f)) }, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(f * 100), 'aria-label': t('info.progress') },
    h('i', { style: { width: Math.max(2, f * 100) + '%' } }), dotted() ? dotText(percent(f), true) : h('b', {}, percent(f)))
const formatSize = bytes => bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

// held upright a tablet has less room than on its side, so each way remembers its own choice
const sideKey = () => platform.kind === 'android' && innerHeight > innerWidth ? 'sideTall' : 'side'

const LABELS = ['#d64545', '#e0852b', '#d4ac14', '#3f9d5a', '#1f97a3', '#3b7ddd', '#8a5cd0', '#d65a98', '#7b8794']
const labelled = ({ c }) => c ? { className: 'labelled', style: { '--label': c } } : {}
/** Colours for a shelf label: some ready ones, none, or one of one's own. */
const labelColours = (value, onPick) => {
    const box = h('div.label-colours'), place = h('div.own-colour')
    let own = value && !LABELS.includes(value) ? value : '#a0703c'
    const draw = () => box.replaceChildren(
        h('button.label-colour.none', { type: 'button', 'aria-pressed': String(!value), title: t('colour.none'), 'aria-label': t('colour.none'), onClick: () => pick('') }, icon('x')),
        ...LABELS.map(colour => h('button.label-colour', { type: 'button', 'aria-pressed': String(value === colour), 'aria-label': colour, style: { '--label': colour }, onClick: () => pick(colour) }, value === colour && icon('check'))),
        h('button.choice.dotted.own', { type: 'button', 'aria-pressed': String(!!value && !LABELS.includes(value)), style: { '--dot': own }, onClick: () => {
            if (place.firstChild) return place.replaceChildren()
            pick(own, true)
            place.replaceChildren(colourPicker(own, colour => { own = colour; pick(colour, true) }))
        } }, t('colour.own')))
    const pick = (colour, keep) => {
        value = colour
        if (!keep) place.replaceChildren()
        onPick(colour)
        draw()
    }
    draw()
    return h('div.shelf-colours', {}, h('p.hint', {}, t('shelf.colour')), box, place)
}

export class LibraryView {
    route = { view: 'all' }
    query = ''
    selected = null
    #items = []
    #resize = new ResizeObserver(() => this.#measure())
    #drawer = null

    constructor({ openBook, openSettings, openStyles, openLanguages, openSource, sources, commands, onShown, onRestore }) {
        Object.assign(this, { openBook, openSettings, openStyles, openLanguages, openSource, sources, commands, onShown, onRestore })
        this.search = h('input', {
            type: 'search', enterKeyHint: 'search', autocomplete: 'off', spellcheck: false,
            onInput: () => { this.query = this.search.value; this.#searchChanged() },
            onKeydown: e => {
                if (e.isComposing) return
                if (e.key === 'Escape' && (this.query || this.#searching)) { e.preventDefault(); e.stopPropagation(); this.clearSearch() }
                if (e.key === 'Enter') this.search.blur()
            },
        })
        this.nav = h('nav.side')
        this.bar = h('header.bar')
        this.heading = h('div.heading')
        this.#scroll = h('div.shelf', { tabIndex: -1, onScroll: () => this.#paint() })
        this.#canvas = h('div.canvas')
        this.#scroll.append(this.heading, this.#canvas)
        this.pull = h('div.pull', {}, icon('refresh'))
        this.field = new DotField()
        this.el = h('div.library', {}, this.field.el, this.nav, h('main', {}, this.bar, h('div.shelf-wrap', {}, this.pull, this.#scroll)))
        this.#resize.observe(this.#scroll)
        this.#gestures()
        store.addEventListener('books', () => {
            // A hidden or removed book must not remain a target for bulk actions.
            if (this.selected) for (const id of this.selected) {
                const book = store.get(id)
                if (!book || book.away || store.isHidden(book.p)) this.selected.delete(id)
            }
            this.render()
        })
        store.addEventListener('book', ({ detail }) => {
            this.#refreshBook(detail)
            // A new title can either enter or leave the results. Batch indexer updates.
            if ((this.query.trim() || ['author', 'authors'].includes(this.route.view)) && !this.#refreshPending) {
                this.#refreshPending = setTimeout(() => {
                    this.#refreshPending = 0
                    this.render()
                }, 150)
            }
        })
        store.addEventListener('scan', ({ detail }) => this.el.classList.toggle('scanning', detail))
        this.localise()
    }
    #scroll
    #canvas

    localise() {
        // Labels on the persistent toolbar also belong to the current language.
        this.bar.replaceChildren()
        this.bar.className = 'bar'
        this.search.placeholder = t('search.placeholder')
        this.search.setAttribute('aria-label', t('search.placeholder'))
        this.render()
    }
    #filters = {}
    #searchOrder = 'relevance'
    #readingOrder = 'read'
    #visibleFolder(path) {
        return !store.isHidden(path) && store.shownFolders.some(root => root === path || isInside(path, root))
    }
    get #searching() { return !!(this.query.trim() || this.#filters.folder || this.#filters.format) }
    #searchChanged() {
        this.#last = -1
        this.#scroll.scrollTop = 0
        if (!this.query.trim()) this.#searchOrder = 'relevance'
        this.render()
    }
    clearSearch() {
        this.search.value = this.query = ''
        this.#filters = {}
        this.#searchChanged()
    }
    #searchBox() {
        return h('div.search.book-search', {}, icon('search'), this.search,
            iconButton('x', t('search.clear'), () => { this.clearSearch(); this.search.focus() }, { className: 'icon-btn clear-query' }),
            iconButton('funnel', t('search.filter'), () => this.#openFilters(), { className: 'icon-btn filter-toggle', 'aria-haspopup': 'dialog' }))
    }
    #syncSearch() {
        const box = this.bar.querySelector('.book-search')
        box.classList.toggle('filled', this.#searching || !!this.query)
        const { folder, format } = this.#filters
        box.querySelector('.filter-toggle').setAttribute('aria-pressed', String(!!(folder || format)))
    }
    #openFilters() {
        const books = store.visible
        const folders = searchFolders(books, store.shownFolders, language())
        const formats = [...new Set(books.map(b => b.f))].sort()
        // A refresh can empty the current scope while the filter is still active.
        if (this.#filters.folder && !folders.includes(this.#filters.folder)) folders.push(this.#filters.folder)
        if (this.#filters.format && !formats.includes(this.#filters.format)) formats.push(this.#filters.format)
        const field = (key, all, options, label = value => value) => {
            const select = h('select.field', { name: key }, h('option', { value: '' }, t(all)),
                options.map(value => h('option', { value }, label(value))))
            select.value = this.#filters[key] || ''
            return select
        }
        const folder = field('folder', 'search.folders', folders, path =>
            baseName(path) && dirName(path) ? baseName(path) + '  —  ' + dirName(path) : path)
        const pathHint = h('p.hint.filter-path')
        const showPath = () => { pathHint.hidden = !folder.value; pathHint.textContent = folder.value }
        folder.addEventListener('change', showPath)
        showPath()
        const format = field('format', 'search.formats', formats)
        const apply = filters => {
            this.#filters = filters
            dialog.close()
            this.#searchChanged()
        }
        const form = h('form.search-filters', { onSubmit: e => {
            e.preventDefault()
            apply({ folder: folder.value, format: format.value })
        } },
            h('label', {}, t('nav.folders'), folder), pathHint,
            h('p.hint', {}, t('search.subfolders')),
            h('label', {}, t('nav.formats'), format),
            h('div.actions', {}, button(null, t('search.reset'), () => apply({})),
                h('button.btn.primary', { type: 'submit' }, t('done'))))
        const dialog = sheet(h('span.with-icon', {}, icon('funnel'), t('search.filter')), form)
    }
    #filterChips() {
        const { folder, format } = this.#filters
        if (!folder && !format) return null
        const chip = (key, name, value) => h('button.filter-chip', {
            type: 'button', title: value, 'aria-label': t('search.remove', { value }),
            onClick: () => {
                delete this.#filters[key]
                this.#searchChanged()
                this.bar.querySelector('.filter-toggle')?.focus({ preventScroll: true })
            },
        }, icon(name), h('span', {}, key === 'folder' ? baseName(value) || value : value), icon('x'))
        return h('div.filter-chips', {}, folder && chip('folder', 'folder', folder), format && chip('format', 'format', format))
    }
    focusSearch() { this.search.focus(); this.search.select() }
    go(route) {
        this.route = route
        this.closeDrawer()
        this.clearSearch()
    }
    /** For the Android back button and Escape: one step up, or false at the top. */
    up() {
        if (this.selected) { this.stopSelecting(); return true }
        if (this.query || this.#searching) { this.clearSearch(); return true }
        const { view, path } = this.route
        if (view === 'folder') {
            const root = store.shownFolders.filter(f => f === path || isInside(path, f)).sort((a, b) => b.length - a.length)[0]
            const parent = dirName(path)
            this.go(path === root || !root ? { view: 'folders' }
                : { view: 'folder', path: parent.length <= root.length ? root : parent })
            return true
        }
        const parent = { author: 'authors', format: 'formats' }[view]
        if (parent) { this.go({ view: parent }); return true }
        if (view !== 'all') { this.go({ view: 'all' }); return true }
        return false
    }

    // ---- what to show
    get #sortKey() {
        if (this.query.trim()) return this.#searchOrder
        return !this.#searching && this.route.view === 'reading' ? this.#readingOrder : store.settings.sort
    }
    #sorted(books) {
        const collator = new Intl.Collator(language(), { numeric: true })
        const by = {
            title: (a, b) => collator.compare(a.t, b.t),
            author: (a, b) => (!a.a - !b.a) || collator.compare(a.a, b.a) || collator.compare(a.t, b.t),
            added: (a, b) => b.added - a.added,
            read: (a, b) => (store.state(b.id).last ?? 0) - (store.state(a.id).last ?? 0) || b.added - a.added,
        }
        return books.sort(by[this.#sortKey] ?? by.added)
    }
    #content() {
        const books = store.visible
        if (this.#searching) {
            const found = searchBooks(filterBooks(books, this.#filters), this.query)
            return { title: t('search.results'), books: this.#sortKey === 'relevance' ? found : this.#sorted(found), searching: true }
        }
        const { view } = this.route
        const rows = (groups, make) => [...groups].map(make)
        const group = key => {
            const map = new Map()
            for (const book of books) { const k = key(book); map.set(k, (map.get(k) ?? 0) + 1) }
            return map
        }
        switch (view) {
            case 'reading': return { title: t('nav.reading'), books: this.#sorted(books.filter(b => store.state(b.id).last)), empty: t('empty.reading') }
            case 'favourites': return { title: t('nav.favourites'), books: this.#sorted(books.filter(b => b.fav)), empty: t('empty.favourites') }
            case 'shelf': {
                const shelf = store.shelves.find(s => s.id === this.route.id)
                if (!shelf) break
                return { title: shelf.name, shelf, books: this.#sorted(books.filter(b => b.sh?.includes(shelf.id))), empty: t('empty.shelf'), pick: true }
            }
            case 'authors': {
                const collator = new Intl.Collator(language())
                return { title: t('nav.authors'), rows: rows(group(b => b.a), x => x)
                    .sort((a, b) => !a[0] - !b[0] || collator.compare(a[0], b[0]))
                    .map(([name, n]) => ({ icon: 'author', label: name || t('author.unknown'), n, run: () => this.go({ view: 'author', name }) })) }
            }
            case 'author': return { title: this.route.name || t('author.unknown'), books: this.#sorted(books.filter(b => b.a === this.route.name)), up: true }
            case 'formats': return { title: t('nav.formats'), rows: rows(group(b => b.f), ([name, n]) =>
                ({ icon: 'format', label: name, n, run: () => this.go({ view: 'format', name }) })).sort((a, b) => b.n - a.n) }
            case 'format': return { title: this.route.name, books: this.#sorted(books.filter(b => b.f === this.route.name)), up: true }
            case 'folders': return { title: t('nav.folders'), empty: t('empty.hidden'), rows: store.shownFolders.map(path => ({
                icon: 'folder', label: baseName(path) || path, detail: path, n: books.filter(b => isInside(b.p, path)).length, busy: store.reading.has(path),
                run: () => this.go({ view: 'folder', path }) })), addFolder: true }
            case 'folder': {
                const { path } = this.route
                const inside = books.filter(b => isInside(b.p, path))
                const children = new Map()
                const here = []
                for (const book of inside) {
                    const rest = book.p.slice(path.replace(/[\\/]+$/, '').length + 1)
                    const cut = rest.search(/[\\/]/)
                    if (cut < 0) here.push(book)
                    else children.set(rest.slice(0, cut), (children.get(rest.slice(0, cut)) ?? 0) + 1)
                }
                const separator = path.includes('\\') ? '\\' : '/'
                const collator = new Intl.Collator(language(), { numeric: true })
                return { title: baseName(path) || path, books: this.#sorted(here), up: true, rows: [...children]
                    .sort((a, b) => collator.compare(a[0], b[0])).map(([name, n]) => ({
                        icon: 'folder', label: name, n,
                        run: () => this.go({ view: 'folder', path: path.replace(/[\\/]+$/, '') + separator + name }) })) }
            }
        }
        return { title: t('nav.all'), books: this.#sorted(books), empty: t('empty.folder') }
    }

    // ---- the side list can be put away; narrow windows have a drawer instead
    get #sideShut() { return !narrow() && store.folders.length > 0 && store.settings[sideKey()] === 'shut' }
    toggleSide() {
        store.set({ [sideKey()]: this.#sideShut ? 'open' : 'shut' })
        this.render()
        this.el.querySelector(this.#sideShut ? '.show-side' : '.hide-side')?.focus({ preventScroll: true })
    }

    // ---- drawing
    render() {
        if (this.hidden) { this.stale = true; return }
        this.stale = false
        if (this.route.view === 'folder' && !this.#visibleFolder(this.route.path)) this.route = { view: 'folders' }
        const { folder } = this.#filters
        if (folder && !this.#visibleFolder(folder)) delete this.#filters.folder
        if (!store.folders.length) {
            this.#filters = {}
            this.query = this.search.value = ''
            this.selected = this.picking = null
        }
        this.el.classList.toggle('side-shut', this.#sideShut)
        this.#renderNav()
        this.#renderBar()
        this.showField()
        const first = !store.folders.length
        this.el.classList.toggle('first-run', first)
        this.heading.classList.toggle('vista', !first && !this.#searching && !this.selected && ['all', 'reading', 'favourites'].includes(this.route.view))
        this.el.querySelector('.ide-status')?.remove()
        if (first) return this.#welcome()
        const content = this.content = this.#content()
        const unreachable = (store.unreachable ?? []).filter(path => this.#visibleFolder(path)), nothing = !store.shownFolders.length
        const { title, books = [], rows = [], up, empty, shelf, addFolder } = content
        const resume = store.settings.style !== 'ide' && this.route.view === 'all' && !this.#searching ? this.#latest() : null
        const count = books.length || !rows.length ? t('count.books', { n: books.length.toLocaleString() }) : ''
        const ide = store.settings.style === 'ide'
        if (ide) this.el.querySelector('main').append(statusBar(title, count, this))
        this.heading.classList.toggle('continuing', !!resume)
        this.heading.replaceChildren(...[
            unreachable.length && h('div.notice', { role: 'status' }, icon('info'),
                h('span', {}, t(platform.hasAccess() ? 'folder.unreachable' : 'folder.noaccess', { path: unreachable.join('、') })),
                !platform.hasAccess() && button(null, t('access.allow'), () => platform.requestAccess())),
            ide && !this.selected && recentTabs(this.#searching ? 'search' : this.route.view, title, (book, target) => {
                this.#pressed = target
                this.openBook(book)
            }),
            resume && h('button.resume', { type: 'button', dataset: { id: resume.id }, onClick: e => { this.#pressed = e.currentTarget; this.openBook(resume) } }, cover(resume, true),
                h('span', {}, h('small', {}, t('resume')), h('strong', {}, resume.t), readBar(store.state(resume.id).f ?? 0))),
            this.#filterChips(),
            h('div.title-row', {}, up && iconButton('back', t('up'), () => this.up()),
                shelf?.c && h('span.shelf-tag', { style: { '--label': shelf.c } }, icon('shelf')), h('h1', {}, title), h('span.count', {}, count),
                h('span.gap'), !!books.length && button('sort', t('sort.' + this.#sortKey), e => this.#sortMenu(e.currentTarget), { className: 'only-narrow sort', title: t('sort') }),
                !!books.length && !this.selected && !shelf && button('select', t('select.several'), () => this.startSelecting(), { className: 'only-narrow sort', title: t('select.several') }),
                shelf && !this.selected && !!books.length && button('plus', t('shelf.pick'), () => this.pickBooks(shelf), { className: 'pick-books' }),
                addFolder && button('reading', t('file.open'), () => this.openFile(), { className: 'framed', title: t('file.open.hint') }),
                addFolder && button('plus', t('folder.add'), () => addFolders(), { className: 'framed' }),
                shelf && iconButton('more', t('shelf.manage'), e => this.#shelfMenu(shelf, e.currentTarget))),
            rows.length && this.#rows(rows),
            !books.length && !rows.length && h('div.empty', {}, h('p', {}, this.query.trim() ? t('search.none', { q: this.query }) : this.#searching ? t('search.empty') : nothing ? t('empty.hidden') : store.scanning ? t('scanning') : empty ?? t('empty.folder')),
                shelf && !this.selected && button('plus', t('shelf.pick'), () => this.pickBooks(shelf), { className: 'primary' }),
                this.route.view === 'all' && !this.#searching && !store.scanning && !nothing && button('folder', t('folder.add'), () => addFolders())),
        ].filter(Boolean))
        this.#items = books
        if (this.selected) this.#renderChoosing()
        this.#measure(true)
    }
    // thousands of authors are drawn as they come into sight
    #rowsShown = 0
    #rowsOf = ''
    #rows(rows) {
        const key = JSON.stringify(this.route)
        if (key !== this.#rowsOf) { this.#rowsOf = key; this.#rowsShown = 200 }
        const list = h('div.rows'), end = h('div')
        const draw = from => list.append(...rows.slice(from, this.#rowsShown).map(row => h('button.row', { type: 'button', onClick: row.run },
                icon(row.icon), h('span', {}, row.label, row.detail && h('small', {}, row.detail)), row.busy ? h('em.busy', { role: 'status' }, icon('refresh'), t('folder.reading')) : h('em', {}, row.n.toLocaleString()))))
        draw(0)
        if (rows.length <= this.#rowsShown) return list
        const watcher = new IntersectionObserver(([{ isIntersecting }]) => {
            if (!end.isConnected) return watcher.disconnect()
            if (!isIntersecting) return
            const from = this.#rowsShown
            this.#rowsShown += 300
            end.remove()
            draw(from)
            if (this.#rowsShown < rows.length) list.append(end)
            else watcher.disconnect()
            // still in sight when the new rows are short: look again
            watcher.unobserve(end); if (end.isConnected) watcher.observe(end)
        }, { root: this.#scroll, rootMargin: '1200px' })
        list.append(end)
        watcher.observe(end)
        return list
    }
    /** Behind the glass: the cover of the book that is being read. */
    showField() {
        this.field.on = store.settings.style === 'glass'
        const book = this.#latest() ?? store.visible.find(book => book.c)
        this.field.show(book?.c ? platform.coverURL(book.id, book.c) : null)
    }
    #latest() {
        let best = null
        for (const book of store.visible) {
            const { last, f } = store.state(book.id)
            if (last && f < 0.999 && last > (best ? store.state(best.id).last : 0)) best = book
        }
        return best
    }
    #welcome() {
        this.#items = []
        this.#cells.clear()
        this.#canvas.replaceChildren()
        this.#canvas.style.height = '0'
        const access = platform.hasAccess()
        this.heading.replaceChildren(h('div.welcome', {},
            iconButton('globe', t('settings.language'), () => this.openLanguages(), { className: 'icon-btn welcome-language' }),
            h('div.stack', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
            h('h1', {}, t('welcome.title')), h('p', {}, t(access ? 'welcome.text' : 'welcome.access')),
            access ? button('folder', t('folder.choose'), () => addFolders(), { className: 'primary big' })
                : button('check', t('access.allow'), () => platform.requestAccess(), { className: 'primary big' }),
            button('reading', t('file.open'), () => this.openFile(), { title: t('file.open.hint') }),
            h('p.hint', {}, t('welcome.hint'))))
    }
    #navItem(name, label, route, n, { className = '', ...extra } = {}) {
        const now = JSON.stringify(this.route) === JSON.stringify(route)
            || { author: 'authors', format: 'formats', folder: 'folders' }[this.route.view] === route.view
        return h('button.nav-item', {
            type: 'button', className: `nav-item ${className}`, 'aria-current': now && !this.#searching ? 'page' : null, onClick: () => this.go(route), ...extra,
        }, icon(name), h('span', {}, label), n !== undefined && h('em', {}, n ? n.toLocaleString() : ''))
    }
    #renderNav() {
        const books = store.visible
        const { sources } = this
        this.nav.replaceChildren(...[
            ...(store.settings.style === 'ide' ? [activityRail(this, this.#searching)] : []),
            h('div.side-head', {}, h('div.brand', {}, dotted() ? dotText('ReadExtra', store.settings.style === 'classicmac') : 'ReadExtra'),
                iconButton('sideshut', t('side.hide'), () => this.toggleSide(), { className: 'icon-btn hide-side' })),
            h('div.nav-scroll', {},
                h('div.nav-group', {},
                    this.#navItem('reading', t('nav.reading'), { view: 'reading' }, books.filter(b => store.state(b.id).last).length),
                    this.#navItem('all', t('nav.all'), { view: 'all' }, books.length),
                    this.#navItem('heart', t('nav.favourites'), { view: 'favourites' }, books.filter(b => b.fav).length)),
                h('div.nav-group', {}, h('h2', {}, t('nav.shelves')),
                    store.shelves.map(shelf => this.#navItem('shelf', shelf.name, { view: 'shelf', id: shelf.id },
                        books.filter(b => b.sh?.includes(shelf.id)).length, {
                            ...labelled(shelf),
                            onContextmenu: e => { e.preventDefault(); this.#shelfMenu(shelf, e) },
                            onDragover: e => { if (this.#dragging) { e.preventDefault(); e.currentTarget.classList.add('drop') } },
                            onDragleave: e => e.currentTarget.classList.remove('drop'),
                            onDrop: e => { e.preventDefault(); this.#addToShelf(this.#dragging ?? [], shelf) },
                        })),
                    h('button.nav-item.quiet', { type: 'button', onClick: () => this.newShelf() }, icon('plus'), h('span', {}, t('shelf.new')))),
                h('div.nav-group', {}, h('h2', {}, t('nav.browse')),
                    this.#navItem('author', t('nav.authors'), { view: 'authors' }),
                    h('div.nav-with', {}, this.#navItem('folder', t('nav.folders'), { view: 'folders' }),
                        iconButton('plus', t('folder.add'), () => { this.closeDrawer(); addFolders(null, () => this.go({ view: 'folders' })) })),
                    this.#navItem('format', t('nav.formats'), { view: 'formats' }),
                    h('button.nav-item', { type: 'button', onClick: () => { this.closeDrawer(); this.openStyles() } }, icon('palette'), h('span', {}, t('settings.style')))),
                sources().length > 0 && h('div.nav-group', {}, h('h2', {}, t('nav.sources')), sources().map(source =>
                    h('button.nav-item', { type: 'button', onClick: () => { this.closeDrawer(); this.openSource(source) } }, icon('source'), h('span', {}, source.name))))),
            h('div.nav-group.nav-foot', {},
                h('button.nav-item', { type: 'button', onClick: () => { this.closeDrawer(); this.openSettings() } }, icon('settings'), h('span', {}, t('settings'))),
                iconButton('help', t('help'), () => { this.closeDrawer(); openHelp() }),
                iconButton('globe', t('settings.language'), () => { this.closeDrawer(); this.openLanguages() })),
        ])
    }
    #renderBar() {
        if (this.selected) return this.#renderChoosing()
        const { settings } = store
        if (this.bar.classList.contains('selecting')) this.bar.replaceChildren()
        this.bar.className = 'bar'
        const focused = document.activeElement === this.search
        if (!this.search.isConnected || !this.bar.contains(this.search)) this.bar.replaceChildren(
            button('menu', t('menu'), () => this.openDrawer(), { className: 'only-narrow stacked' }),
            iconButton('sideopen', t('side.show'), () => this.toggleSide(), { className: 'icon-btn show-side' }),
            this.#searchBox(),
            h('div.pill.only-roomy', {}, this.selectButton = h('div'), this.sortButton = h('div'), this.viewButton = h('div'), this.refreshButton = h('div')))
        this.#syncSearch()
        this.selectButton.replaceChildren(button('select', t('select.several'), () => this.startSelecting(), { title: t('select.several') }))
        this.sortButton.replaceChildren(button('sort', t('sort.' + this.#sortKey), e => this.#sortMenu(e.currentTarget), { title: t('sort') }))
        const grid = settings.view === 'grid'
        this.viewButton.replaceChildren(button(grid ? 'list' : 'grid', t(grid ? 'view.list' : 'view.grid'), () => this.#toggleView(), { title: t(grid ? 'view.aslist' : 'view.asgrid') }))
        this.refreshButton.replaceChildren(button('refresh', t('refresh'), () => this.refresh(), { className: 'refresh', title: t('refresh') }))
        if (focused) this.search.focus()
    }

    /** The bar while several books are being chosen. Searching goes on meanwhile. */
    #renderChoosing() {
        const { bar, picking } = this, n = this.selected.size
        const shelf = !picking && this.route.view === 'shelf' && !this.#searching ? store.shelves.find(s => s.id === this.route.id) : null
        const ids = () => [...this.selected]
        const needs = (...args) => { const el = button(...args); el.dataset.needs = ''; return el }
        const key = [picking?.id, shelf?.id, store.settings.deleteFiles, language()].join()
        if (!bar.classList.contains('selecting') || bar.dataset.key !== key) {
            const focused = document.activeElement === this.search
            bar.className = 'bar selecting' + (bar.classList.contains('finding') ? ' finding' : '')
            bar.dataset.key = key
            bar.replaceChildren(...[iconButton('x', t('cancel'), () => this.stopSelecting()),
                h('strong.chosen', { role: 'status' }), picking && h('span.picking', {}, picking.c && h('span.shelf-tag', { style: { '--label': picking.c } }, icon('shelf')), t('shelf.picking', { name: picking.name })),
                h('span.gap'),
                this.#searchBox(),
                iconButton('search', t('search'), () => { bar.classList.toggle('finding'); if (bar.classList.contains('finding')) this.search.focus(); else if (this.query || this.#searching) this.clearSearch() }, { className: 'icon-btn find-toggle' }),
                button('select', t('select.all'), () => {
                    const all = this.#items.every(({ id }) => this.selected.has(id))
                    for (const { id } of this.#items) all ? this.selected.delete(id) : this.selected.add(id)
                    this.render()
                }, { className: 'all' }),
                ...picking ? [button('check', t('done'), () => this.#picked(), { className: 'finish' })] : [
                    needs('shelf', t('shelf.add'), () => this.chooseShelves(ids())),
                    shelf && needs('minus', t('shelf.take'), () => {
                        const taken = ids().filter(id => store.get(id)?.sh?.includes(shelf.id))
                        store.setShelf(taken, shelf.id, false)
                        this.stopSelecting()
                        toast(t('shelf.taken', { n: taken.length, name: shelf.name }), t('undo'), () => store.setShelf(taken, shelf.id, true))
                    }),
                    needs('heart', t('nav.favourites'), () => {
                        const list = ids()
                        store.setFavourite(list, true)
                        this.stopSelecting()
                        toast(t('favourite.added', { n: list.length }))
                    }),
                    store.settings.deleteFiles && needs('trash', t('delete'), () => this.deleteFiles(ids())),
                ]].filter(Boolean))
            if (focused) this.search.focus()
        }
        this.#syncSearch()
        bar.querySelector('.chosen').textContent = t('selected', { n: n.toLocaleString() })
        for (const el of bar.querySelectorAll('[data-needs]')) el.disabled = !n
        const all = this.#items.length > 0 && this.#items.every(({ id }) => this.selected.has(id))
        const label = bar.querySelector('.all span')
        if (label) label.textContent = t(all ? 'select.none' : 'select.all')
    }

    #toggleView() {
        store.set({ view: store.settings.view === 'grid' ? 'list' : 'grid' })
        this.render()
    }
    #sortMenu(at) {
        const { view } = store.settings
        const sorts = ['added', 'read', 'title', 'author']
        if (this.query.trim()) sorts.unshift('relevance')
        menu([
            ...sorts.map(sort => ({
                label: t('sort.' + sort), checked: this.#sortKey === sort, run: () => {
                    if (this.query.trim()) this.#searchOrder = sort
                    else if (!this.#searching && this.route.view === 'reading') this.#readingOrder = sort
                    else store.set({ sort })
                    this.#last = -1
                    this.#scroll.scrollTop = 0
                    this.render()
                },
            })),
            // the phone has no room for these in the bar
            ...(narrow() ? [null,
                { icon: 'select', label: t('select.several'), run: () => this.startSelecting() },
                { icon: view === 'grid' ? 'list' : 'grid', label: t(view === 'grid' ? 'view.aslist' : 'view.asgrid'), run: () => this.#toggleView() },
                { icon: 'refresh', label: t('refresh'), run: () => this.refresh() }] : []),
        ], at, t('sort'))
    }

    // ---- only the rows on screen exist, so thousands of books stay quick
    #columns = 1
    #rowHeight = 0
    #cells = new Map()
    #measure(redraw) {
        const width = this.#canvas.clientWidth
        if (!width) return
        const grid = store.settings.view === 'grid'
        const small = narrow()
        // turning a tablet can bring the side list back or put it away
        if (this.el.classList.contains('side-shut') !== this.#sideShut) return this.el.classList.toggle('side-shut', this.#sideShut)
        this.el.classList.toggle('tight', !small && this.#scroll.clientWidth < 860)
        // every book is a card: the cover, and its title inside the same frame
        const { cell, gap, pad, text } = small ? { cell: 106, gap: 10, pad: 6, text: 64 } : platform.kind === 'android' ? { cell: 130, gap: 14, pad: 8, text: 70 } : { cell: 150, gap: 16, pad: 9, text: 70 }
        const columns = grid ? Math.max(2, Math.floor((width + gap) / (cell + gap))) : width > 980 ? 2 : 1
        const cellWidth = (width - gap * (columns - 1)) / columns
        const coverHeight = Math.round((cellWidth - pad * 2) * 1.42)
        const card = grid ? pad * 2 + coverHeight + text : 92
        // in the bookcase a board runs below every row
        const height = card + (grid ? gap + (['wood', 'grandlibrary'].includes(store.settings.style) ? 26 : 2) : small ? 6 : 8)
        if (!redraw && columns === this.#columns && cellWidth === this.#cellWidth) return this.#paint()
        Object.assign(this, { grid })
        this.#columns = columns
        this.#cellWidth = cellWidth
        this.#gap = gap
        this.#rowHeight = height
        this.#cardHeight = card
        this.#canvas.className = `canvas ${grid ? 'grid' : 'list'}`
        for (const [name, value] of Object.entries({ cover: coverHeight, card, row: height, pad })) this.#canvas.style.setProperty(`--${name}-size`, value + 'px')
        this.#canvas.style.height = Math.ceil(this.#items.length / columns) * height + 'px'
        this.#canvas.replaceChildren()
        this.#cells.clear()
        this.#paint()
    }
    #cellWidth = 0
    #cardHeight = 0
    #gap = 0
    #paint() {
        const { scrollTop, clientHeight } = this.#scroll
        const top = scrollTop - this.#canvas.offsetTop
        const first = Math.max(0, Math.floor((top - clientHeight * 0.6) / this.#rowHeight)) * this.#columns
        const last = Math.min(this.#items.length, Math.ceil((top + clientHeight * 1.6) / this.#rowHeight) * this.#columns)
        for (const [i, el] of this.#cells) if (i < first || i >= last) { el.remove(); this.#cells.delete(i) }
        const fresh = document.createDocumentFragment()
        for (let i = first; i < last; i++) {
            if (this.#cells.has(i)) continue
            const el = this.#cell(this.#items[i], i)
            this.#cells.set(i, el)
            fresh.append(el)
        }
        this.#canvas.append(fresh)
        this.onShown?.(this.#items.slice(first, last).map(book => book.id))
    }
    #cell(book, i) {
        const { f, last } = store.state(book.id)
        const started = last && f > 0
        const chosen = this.selected?.has(book.id)
        const marks = store.shelves.filter(s => s.c && book.sh?.includes(s.id)).slice(0, 5)
        const labels = () => marks.length > 0 && h('span.labels', { title: marks.map(s => s.name).join('、') }, marks.map(s => h('i', { style: { background: s.c } })))
        const open = e => {
            if (this.selected && e.shiftKey) return this.#toggleUpTo(i)
            if (this.selected || e.ctrlKey || e.metaKey) return this.#toggle(book, i)
            this.#pressed = el
            this.openBook(book)
        }
        const el = h('article.book', {
            tabIndex: 0, dataset: { id: book.id, ...(store.settings.style === 'ide' ? { line: i + 1, format: book.f } : {}) }, 'aria-selected': this.selected ? String(!!chosen) : null, draggable: platform.kind === 'desktop',
            onClick: e => { if (!e.target.closest('.more')) open(e) },
            onKeydown: e => {
                if (e.target !== el) return
                if (e.key === 'Enter') open(e)
                if (e.key === ' ') { e.preventDefault(); this.#toggle(book, i) }
                const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: this.#columns, ArrowUp: -this.#columns }[e.key]
                if (step) { e.preventDefault(); this.#focus(i + step) }
            },
            onContextmenu: e => {
                e.preventDefault()
                if (platform.kind === 'android') this.#toggle(book)
                else this.bookMenu(book, e)
            },
            onDragstart: e => {
                this.#dragging = this.selected?.has(book.id) ? [...this.selected] : [book.id]
                e.dataTransfer.effectAllowed = 'copy'
                e.dataTransfer.setData('text/plain', book.t)
            },
            onDragend: () => { this.#dragging = null },
        }, h('div.cover-box', { dataset: { format: book.f } }, cover(book, !this.grid), this.grid && labels(), this.grid && started && readBar(f), book.fav && h('span.fav', { title: t('nav.favourites') }, icon('heart')),
            this.selected && h('span.pick', {}, chosen && icon('check'))),
        h('div.about', {}, h('strong', {}, book.t), h('span.author', {}, book.a || (this.grid ? '' : t('author.unknown'))),
            h('span.facts', {}, h('b', {}, book.f), !this.grid && labels(), !this.grid && h('span', {}, formatSize(book.s)),
                !this.grid && started && readBar(f))),
        iconButton('more', t('book.menu', { title: book.t }), e => this.bookMenu(book, e.currentTarget), { className: 'icon-btn more' }))
        const column = i % this.#columns
        Object.assign(el.style, {
            width: this.#cellWidth + 'px', left: column * (this.#cellWidth + this.#gap) + 'px',
            top: Math.floor(i / this.#columns) * this.#rowHeight + 'px', height: this.#cardHeight + 'px',
        })
        return el
    }
    /** The cover of a book, as far as it can be seen: in the shelf or in "continue reading". */
    coverOnScreen(id) {
        const place = this.#pressed?.isConnected && this.#pressed.dataset.id === id ? this.#pressed : this.el.querySelector(`.book[data-id="${CSS.escape(id)}"]`)
        this.#pressed = null
        return place?.querySelector('.cover')
    }
    #pressed = null
    #focus(i) {
        if (i < 0 || i >= this.#items.length) return
        const top = Math.floor(i / this.#columns) * this.#rowHeight + this.#canvas.offsetTop
        const { scrollTop, clientHeight } = this.#scroll
        if (top < scrollTop) this.#scroll.scrollTop = top - 8
        else if (top + this.#rowHeight > scrollTop + clientHeight) this.#scroll.scrollTop = top + this.#rowHeight - clientHeight
        this.#paint()
        this.#cells.get(i)?.focus({ preventScroll: true })
    }
    #refreshPending = 0
    #refreshBook(book) {
        const i = this.#items.findIndex(b => b.id === book.id)
        if (i < 0) return
        this.#items[i] = book
        const old = this.#cells.get(i)
        if (!old || this.hidden) return
        const el = this.#cell(book, i)
        old.replaceWith(el)
        this.#cells.set(i, el)
    }

    // ---- choosing several books
    #dragging = null
    #last = -1
    startSelecting() { this.selected = new Set(); this.#last = -1; this.render() }
    /** Chooses the books of one shelf among all books; those already in it are ticked. */
    pickBooks(shelf) {
        this.picking = shelf
        this.selected = new Set(store.visible.filter(b => b.sh?.includes(shelf.id)).map(b => b.id))
        this.#last = -1
        this.go({ view: 'all' })
    }
    #picked() {
        const { picking: { id, name }, selected } = this
        const before = new Set(store.visible.filter(b => b.sh?.includes(id)).map(b => b.id))
        const added = [...selected].filter(book => !before.has(book)), taken = [...before].filter(book => !selected.has(book))
        if (added.length) store.setShelf(added, id, true)
        if (taken.length) store.setShelf(taken, id, false)
        this.stopSelecting()
        this.go({ view: 'shelf', id })
        const text = [added.length && t('shelf.added', { n: added.length, name }), taken.length && t('shelf.taken', { n: taken.length, name })].filter(Boolean).join(/^(zh|ja)/.test(language()) ? '，' : ', ')
        if (text) toast(text, t('undo'), () => { if (added.length) store.setShelf(added, id, false); if (taken.length) store.setShelf(taken, id, true) })
    }
    /** Shift and click: everything from the last one to this one. */
    #toggleUpTo(i) {
        const from = this.#last < 0 ? i : this.#last
        for (let k = Math.min(from, i); k <= Math.max(from, i); k++) if (this.#items[k]) this.selected.add(this.#items[k].id)
        this.#last = i
        this.render()
    }
    #toggle(book, i = this.#items.indexOf(book)) {
        const start = !this.selected
        this.#last = i
        this.selected ??= new Set()
        this.selected.has(book.id) ? this.selected.delete(book.id) : this.selected.add(book.id)
        if (start) { navigator.vibrate?.(15); return this.render() }
        this.#renderBar()
        this.#refreshBook(book)
    }
    stopSelecting() {
        const { picking } = this
        this.picking = null
        if (!this.selected) return
        this.selected = null
        this.bar.replaceChildren()
        // giving up leads back to where it began
        if (picking && this.route.view !== 'shelf') this.go({ view: 'shelf', id: picking.id })
        else this.render()
    }

    // ---- menus
    bookMenu(book, at) {
        const { commands } = this
        menu([
            { icon: 'reading', label: t('book.open'), run: () => this.openBook(book) },
            { icon: 'heart', label: t(book.fav ? 'favourite.remove' : 'favourite.add'), run: () => store.setFavourite([book.id], !book.fav) },
            { icon: 'shelf', label: t('shelf.add'), run: () => this.chooseShelves([book.id]) },
            { icon: 'select', label: t('select.more'), run: () => this.#toggle(book) },
            null,
            !!store.state(book.id).last && { icon: 'undo', label: t('book.unread'), run: () => {
                const before = store.state(book.id)
                store.clearProgress(book.id)
                toast(t('book.unread.done'), t('undo'), () => { store.setState(book.id, { ...before, cleared: undefined }); this.render() })
            } },
            platform.showInFolder && { icon: 'folder', label: t(platform.os === 'mac' ? 'book.finder' : 'book.explorer'), run: () => platform.showInFolder(book.p) },
            { icon: 'edit', label: t('edit'), run: () => this.edit(book) },
            { icon: 'info', label: t('book.info'), run: () => this.info(book) },
            store.settings.deleteFiles && { icon: 'trash', label: t('delete'), danger: true, run: () => this.deleteFiles([book.id]) },
            ...(commands().length ? [null, ...commands().map(c => ({ icon: 'plugin', label: c.title, run: () => c.run(book) }))] : []),
        ], at, book.t)
    }
    /** Really deletes files. Only there after somebody turned it on, and it always asks. */
    async deleteFiles(ids) {
        const books = ids.map(id => store.get(id)).filter(Boolean)
        if (!books.length) return
        const n = books.length.toLocaleString()
        const names = h('ul.file-list', {}, books.slice(0, 6).map(book => h('li', {}, h('strong', {}, book.t), h('small', {}, book.p))),
            books.length > 6 && h('li', {}, t('delete.more', { n: (books.length - 6).toLocaleString() })))
        const what = { windows: 'delete.trash.windows', mac: 'delete.trash.mac', linux: 'delete.trash.mac' }[platform.os] ?? 'delete.gone'
        if (!await confirmSheet(t('delete.ask', { n }), h('div', {}, names, h('p.caution', {}, icon('warn'), h('span', {}, t(what)))), t('delete'), { danger: true })) return
        let { deleted, failed } = await store.deleteFiles(books.map(book => book.id))
        // a network drive or a memory card may have no recycle bin
        const stuck = failed.filter(item => item.reason === 'trash').map(item => item.id)
        if (stuck.length && await confirmSheet(t('delete.forever'), h('p.caution', {}, icon('warn'), h('span', {}, t('delete.notrash', { n: stuck.length.toLocaleString() }))), t('delete.forever'), { danger: true })) {
            const again = await store.deleteFiles(stuck, true)
            deleted += again.deleted
            failed = [...failed.filter(item => item.reason !== 'trash'), ...again.failed]
        }
        this.stopSelecting()
        toast([deleted && t('delete.done', { n: deleted.toLocaleString() }), failed.length && t('delete.failed', { n: failed.length.toLocaleString() })].filter(Boolean).join(' '))
    }
    edit(book) { editBook(book.id, { onRestore: this.onRestore }) }
    info(book) {
        const { f, last } = store.state(book.id)
        const line = (label, value) => value && [h('dt', {}, label), h('dd', {}, value)]
        const dialog = sheet(t('book.info'), h('div.info', {}, cover(book), h('dl', {},
            line(t('sort.title'), book.t), line(t('sort.author'), book.a), line(t('info.format'), `${book.f}　${formatSize(book.s)}`),
            line(t('info.progress'), last ? `${Math.round((f ?? 0) * 100)}%` : t('info.unread')),
            line(t('nav.shelves'), store.shelves.filter(s => book.sh?.includes(s.id)).map(s => s.name).join('、')),
            line(t('info.path'), book.p))), {
            footer: button('edit', t('edit'), () => { dialog.close(); this.edit(store.get(book.id)) }),
        })
    }
    async newShelf(bookIds = []) {
        let colour = ''
        const name = await ask(t('shelf.new'), { placeholder: t('shelf.example'), action: t('create'), extra: labelColours('', c => { colour = c }) })
        if (!name) return null
        const shelf = store.shelves.find(s => s.name === name.trim()) ?? store.addShelf(name, colour)
        if (bookIds.length) this.#addToShelf(bookIds, shelf)
        // an empty shelf is of no use yet: here its books can be chosen
        else if (!this.selected) this.go({ view: 'shelf', id: shelf.id })
        return shelf
    }
    #addToShelf(ids, shelf) {
        store.setShelf(ids, shelf.id, true)
        toast(t('shelf.added', { n: ids.length, name: shelf.name }))
    }
    chooseShelves(ids) {
        if (!store.shelves.length) return this.newShelf(ids).then(() => this.stopSelecting())
        const list = h('div.menu-list')
        const draw = () => list.replaceChildren(...store.shelves.map(shelf => {
            const on = ids.every(id => store.get(id)?.sh?.includes(shelf.id))
            return h('button.menu-item', { type: 'button', role: 'checkbox', 'aria-checked': String(on), onClick: () => { store.setShelf(ids, shelf.id, !on); draw() } },
                h('i.box', {}, on && icon('check')), shelf.c && h('span.shelf-tag', { style: { '--label': shelf.c } }, icon('shelf')), h('span', {}, shelf.name))
        }), h('button.menu-item', { type: 'button', onClick: async () => { dialog.close(); await this.newShelf(ids) } }, icon('plus'), h('span', {}, t('shelf.new'))))
        draw()
        const dialog = sheet(t('shelf.add'), list, {
            onClose: () => this.stopSelecting(),
            footer: h('button.btn.primary', { type: 'button', onClick: () => dialog.close() }, t('done')),
        })
    }
    #shelfMenu(shelf, at) {
        menu([
            { icon: 'plus', label: t('shelf.pick'), run: () => this.pickBooks(shelf) },
            { icon: 'edit', label: t('shelf.rename'), run: async () => {
                const name = await ask(t('shelf.rename'), { value: shelf.name, action: t('save') })
                if (name) store.renameShelf(shelf.id, name)
            } },
            { icon: 'palette', label: t('shelf.colour'), run: () => sheet(`${t('shelf.colour')}：${shelf.name}`, labelColours(shelf.c, colour => store.colourShelf(shelf.id, colour))) },
            { icon: 'trash', label: t('shelf.remove'), run: () => {
                const undo = store.removeShelf(shelf.id)
                if (this.route.id === shelf.id) this.go({ view: 'all' })
                toast(t('shelf.removed', { name: shelf.name }), t('undo'), undo)
            } },
        ], at, shelf.name)
    }

    // ---- refreshing: button, F5, or pulling the list down
    async refresh(quiet) {
        if (!store.folders.length) return
        const { added, removed } = await store.refresh()
        if (added || removed) toast([added && t('refresh.added', { n: added }), removed && t('refresh.removed', { n: removed })].filter(Boolean).join(/^(zh|ja)/.test(language()) ? '，' : ', '))
        else if (!quiet) toast(t('refresh.same'))
    }
    #gestures() {
        const area = this.#scroll
        let start = null, pulled = 0
        area.addEventListener('touchstart', e => { start = area.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; pulled = 0 }, { passive: true })
        area.addEventListener('touchmove', e => {
            if (start === null) return
            pulled = Math.min(90, (e.touches[0].clientY - start) * 0.45)
            if (area.scrollTop > 0) pulled = 0
            this.pull.style.transform = `translate(-50%, ${Math.max(0, pulled)}px) rotate(${pulled * 4}deg)`
            this.pull.classList.toggle('pulling', pulled > 4)
            this.pull.classList.toggle('armed', pulled > 58)
        }, { passive: true })
        area.addEventListener('touchend', () => {
            this.pull.style.transform = ''
            if (pulled > 58) this.refresh()
            start = null
            pulled = 0
            this.pull.classList.remove('armed', 'pulling')
        })
    }
    openDrawer() {
        this.el.classList.add('drawer')
        const scrim = h('div.scrim.drawer-scrim', { onClick: () => this.closeDrawer() })
        this.el.append(scrim)
        const release = pushLayer(() => this.closeDrawer())
        this.#drawer = () => { release(); scrim.remove(); this.el.classList.remove('drawer') }
    }
    closeDrawer() { this.#drawer?.(); this.#drawer = null }
}
