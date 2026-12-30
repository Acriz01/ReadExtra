// Settings: one short page. Translation packs, backup and plugins sit behind
// "advanced", where nobody who just wants to read will run into them.
import { listLanguages, setLanguage, t } from '../i18n/index.js'
import { store } from '../store.js'
import { platform } from '../platform/index.js'
import { plugins } from '../plugins/host.js'
import { copyText, ask, button, choices, confirmSheet, h, sheet, toast, toggle } from './dom.js'
import { icon } from './icons.js'
import { folderSettings } from './folders.js'
import { clearLog, keepLog, logText } from '../log.js'
import { packSettings } from './translate.js'
import { openCloud } from './cloud.js'
import { showLandscape, photoControls } from './landscape.js'
import { setGlass } from './glass.js'
import { openUpdate } from './update.js'
import { openHelp } from './help.js'

/** Sorted by what a style looks like. */
export const STYLES = ['glass', 'plain', 'custom',
    'mac', 'win7', 'classicmac', 'ide', 'terminal', 'dots',
    'rainforest', 'beach', 'reef', 'deepsea', 'space', 'aurora',
    'wood', 'grandlibrary', 'leather', 'kraft', 'indexcard', 'ruled', 'newsprint', 'chalkboard', 'blueprint',
    'ink', 'celadon', 'indigo', 'wave', 'sakura',
    'deco', 'pop', 'terrazzo', 'film',
    'cyber', 'pcb', 'steam',
    'christmas', 'springram']
/** The first style of every group in the picker. */
const GROUPS = { glass: 'basic', mac: 'system', rainforest: 'nature', wood: 'study', ink: 'east', deco: 'design', cyber: 'tech', christmas: 'season' }
/** These share the rules of looks-nature.css, whichever group they are shown in. */
const SCENERY = ['rainforest', 'beach', 'reef', 'deepsea', 'space', 'custom']

export const applyAppearance = () => {
    const { appearance, style } = store.settings
    const root = document.documentElement
    const dark = appearance === 'dark' || appearance === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches
    root.dataset.theme = dark ? 'dark' : 'light'
    root.dataset.style = STYLES.includes(style) ? style : 'glass'
    root.dataset.styleGroup = SCENERY.includes(root.dataset.style) ? 'nature' : ''
    showLandscape()
    setGlass(platform.kind === 'android' ? null : { glass: 'thin', mac: 'thick' }[root.dataset.style])
    platform.setDark(appearance === 'auto' ? 'system' : appearance)
    platform.setBars(dark)
}

const languageOptions = () => [{ code: 'auto', name: t('appearance.auto') }, ...listLanguages()]
/** The globe: one press away from everywhere, for people who cannot read the present language. */
export const openLanguages = onLanguage => {
    const list = h('div.menu-list')
    const draw = () => list.replaceChildren(...languageOptions().map(({ code, name }) => h('button.menu-item', {
        type: 'button', role: 'menuitemradio', 'aria-checked': String(store.settings.language === code), lang: code === 'auto' ? null : code,
        onClick: () => { store.set({ language: code }); setLanguage(code); onLanguage(); dialog.close() },
    }, h('i.icon'), h('span', {}, name), store.settings.language === code && icon('check', 'tick'))))
    draw()
    const dialog = sheet(h('span.with-icon', {}, icon('globe'), t('settings.language')), list)
}

/** Every style is shown as a small picture of itself. */
const stylePicker = onPick => {
    const options = photoControls()
    options.hidden = document.documentElement.dataset.style !== 'custom'
    const group = h('div.styles', { role: 'radiogroup', 'aria-label': t('settings.style') })
    group.append(...STYLES.flatMap(style => [GROUPS[style] && h('h3', {}, t('styles.' + GROUPS[style])), h('button.style-card', {
        type: 'button', role: 'radio', 'aria-checked': String(document.documentElement.dataset.style === style),
        onClick: event => {
            store.set({ style })
            applyAppearance()
            group.querySelector('[aria-checked=true]')?.setAttribute('aria-checked', 'false')
            event.currentTarget.setAttribute('aria-checked', 'true')
            options.hidden = style !== 'custom'
            if (!options.hidden) requestAnimationFrame(() => options.scrollIntoView({ block: 'nearest' }))
            onPick()
        },
    }, h('span', { className: `style-view view-${style}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('b')), h('span', {}, t('style.' + style))), style === 'custom' && options]).filter(Boolean))
    requestAnimationFrame(() => group.querySelector('[aria-checked=true]')?.scrollIntoView({ block: 'nearest' }))
    return group
}

/** The style of the whole app, light or dark. */
export const openStyles = onLook => sheet(h('span.with-icon', {}, icon('palette'), t('settings.style')), h('div.settings', {}, stylePicker(onLook),
    choices(t('settings.theme'), ['auto', 'light', 'dark'].map(value => ({ value, label: t('appearance.' + value) })), store.settings.appearance, appearance => {
        store.set({ appearance })
        applyAppearance()
        onLook()
    })), { wide: true })

export const openSettings = ({ version, onLanguage }) => {
    let dialog
    const body = h('div.settings.cards')
    const head = (name, key) => h('h3', {}, icon(name), t(key))
    const draw = () => body.replaceChildren(
        h('section', {}, head('folder', 'settings.folders'), folderSettings(), h('p.hint', {}, t('settings.folders.hint'))),
        h('section', {}, head('globe', 'settings.language'),
            choices(null, languageOptions().map(({ code, name }) => ({ value: code, label: name })), store.settings.language, language => {
                store.set({ language })
                setLanguage(language)
                onLanguage()
                dialog.panel.querySelector('h2').textContent = t('settings')
                dialog.panel.setAttribute('aria-label', t('settings'))
                draw()
            })),
        h('section', {}, h('button.menu-item.link', { type: 'button', onClick: () => { dialog.close(); openHelp() } }, icon('help'), h('span', {}, t('help')), icon('right'))),
        h('section', {}, h('button.menu-item.link', { type: 'button', onClick: () => { dialog.close(); openAdvanced() } }, icon('wrench'), h('span', {}, t('settings.advanced')), icon('right'))),
        h('section', {}, h('button.menu-item.link.check-update', { type: 'button', onClick: () => openUpdate(version) }, icon('refresh'), h('span', {}, t('update.check')), icon('right'))),
        h('p.hint.version', {}, `ReadExtra ${version}`))
    draw()
    dialog = sheet(t('settings'), body, { wide: true })
}

/** Off unless somebody turns it on, and turning it on says plainly what it means. */
const deleteSwitch = () => {
    const el = h('section.delete-switch')
    const draw = () => {
        const on = store.settings.deleteFiles === true
        el.classList.toggle('on', on)
        el.replaceChildren(h('h3', {}, icon('trash'), t('delete.allow')), toggle(t(on ? 'delete.on' : 'delete.off'), on, async want => {
            if (want) {
                const more = { windows: 'delete.trash.windows', mac: 'delete.trash.mac', linux: 'delete.trash.mac' }[platform.os] ?? 'delete.gone'
                want = await confirmSheet(t('delete.warn.title'), h('div', {}, h('p.caution', {}, icon('warn'), h('span', {}, t('delete.warn'))), h('p.hint', {}, t(more)), h('p.hint', {}, t('delete.warn.ask'))), t('delete.warn.on'), { danger: true })
            }
            store.set({ deleteFiles: want })
            store.flush()
            draw()
        }), h('p.hint', {}, t('delete.allow.hint')))
    }
    draw()
    return el
}

export const openAdvanced = () => {
    const row = (name, label, hint, open) => h('section', {}, h('button.menu-item.link.tall', { type: 'button', onClick: open }, icon(name), h('span', {}, label, h('small', {}, hint)), icon('right')))
    sheet(t('settings.advanced'), h('div.settings.links.cards', {},
        row('translate', t('translate.packs'), t('translate.packs.about'), openPacks),
        row('cloud', t('cloud'), t('cloud.short'), openCloud),
        row('plugin', t('plugin'), t('plugin.short'), openPlugins),
        row('history', t('log'), t('log.short'), openLog),
        deleteSwitch()))
}
/** What the app noted down, for reporting a problem. */
export const openLog = () => {
    keepLog()
    const view = h('pre.log', { tabIndex: 0 }, logText() || '—')
    const dialog = sheet(t('log'), h('div.settings', {}, h('p.hint', {}, t('log.hint')), view), { wide: true, footer: h('div.actions', {},
        button('trash', t('log.clear'), () => { clearLog(); dialog.close() }),
        button('copy', t('copy'), () => copyText(logText())),
        button('download', t('log.save'), async () => {
            try { toast(t('log.saved', { path: await platform.saveLog(logText()) })) } catch (error) { toast(t('log.failed', { e: error.message })) }
        }, { className: 'primary' })) })
    view.scrollTop = view.scrollHeight
}
export const openPacks = () => sheet(t('translate.packs'), h('div.settings', {}, h('p.hint', {}, t('translate.packs.hint')), packSettings()))

export const openPlugins = () => {
    const list = h('div.plugin-list')
    const draw = () => list.replaceChildren(...[...plugins.installed.map(entry => {
        const { manifest, enabled } = entry
        const error = plugins.errorOf(manifest.id)
        return h('div.plugin', {},
            toggle(h('span', {}, manifest.name, ' ', h('small.inline', {}, manifest.version ?? '')), enabled, on => plugins.setEnabled(manifest.id, on)),
            manifest.description && h('p', {}, manifest.description),
            error && h('p.error', {}, error),
            h('div.actions.left', {},
                manifest.settings?.length > 0 && button('settings', t('settings'), () => pluginSettings(entry)),
                button('trash', t('plugin.remove'), () => { plugins.remove(manifest.id); toast(t('plugin.removed')) })))
    }), !plugins.installed.length && h('p.hint', {}, t('plugin.none'))].filter(Boolean))
    draw()
    const add = async (name, data) => {
        let found
        try { found = await plugins.read(name, data) }
        catch (error) { console.warn(error); return toast(t('plugin.invalid', { e: error.message })) }
        const { manifest } = found
        const can = [
            manifest.permissions?.includes('network') && t('plugin.may.network'),
            manifest.permissions?.includes('library') && t('plugin.may.library'),
            manifest.languages?.length && t('plugin.may.language'),
        ].filter(Boolean)
        const text = h('div', {}, h('p', {}, [manifest.name, manifest.version, manifest.author && t('plugin.by', { name: manifest.author })].filter(Boolean).join('　')),
            manifest.description && h('p', {}, manifest.description), can.length > 0 && h('ul', {}, can.map(line => h('li', {}, line))), h('p.hint', {}, t('plugin.trust')))
        if (!await confirmSheet(t('plugin.install'), text, t('plugin.install'))) return
        try {
            await plugins.install(found)
            toast(t('plugin.installed', { name: manifest.name }))
            if (manifest.settings?.length) pluginSettings(plugins.installed.find(p => p.manifest.id === manifest.id))
        } catch (error) { toast(t('plugin.invalid', { e: error.message })) }
    }
    const fromFile = async () => {
        const file = await platform.pickPlugin(t('plugin.file'))
        if (file) await add(file.name, file.data)
    }
    const fromURL = async () => {
        const url = await ask(t('plugin.url'), { placeholder: 'https://', type: 'url', action: t('next'), hint: t('plugin.url.hint') })
        if (!url) return
        try {
            const { status, data } = await platform.request({ url, method: 'GET', headers: {} })
            if (status !== 200) throw new Error('HTTP ' + status)
            await add(new URL(url).pathname.split('/').pop() || 'plugin.zip', data)
        } catch (error) { toast(t('plugin.download', { e: error.message })) }
    }
    const change = () => draw()
    plugins.addEventListener('change', change)
    sheet(t('plugin'), h('div.settings', {}, h('section', {}, h('p.hint', {}, t('plugin.about')), list,
        h('div.actions.left', {}, button('plus', t('plugin.file'), fromFile), button('download', t('plugin.url'), fromURL)))),
    { onClose: () => plugins.removeEventListener('change', change) })
}

const pluginSettings = ({ manifest, settings }) => {
    const values = { ...Object.fromEntries(manifest.settings.map(s => [s.key, s.default ?? ''])), ...settings }
    const form = h('form.plugin-form', { onSubmit: e => {
        e.preventDefault()
        plugins.setSettings(manifest.id, values)
        dialog.close()
        toast(t('saved'))
    } }, manifest.settings.map(({ key, label, type = 'text', placeholder, hint, options }) => type === 'toggle'
        ? toggle(label, !!values[key], value => { values[key] = value }, hint)
        : options ? choices(label, options.map(o => ({ value: o.value ?? o, label: o.label ?? o })), values[key], value => { values[key] = value })
            : h('label', {}, label, h('input.field', { type, value: values[key], placeholder: placeholder ?? '', autocomplete: 'off', onInput: e => { values[key] = e.target.value } }), hint && h('small', {}, hint))),
    h('div.actions', {}, h('button.btn.primary', { type: 'submit' }, t('save'))))
    const dialog = sheet(manifest.name, form)
}
