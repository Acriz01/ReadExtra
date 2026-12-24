// Settings: one short page. Translation packs, backup and plugins sit behind
// "advanced", where nobody who just wants to read will run into them.
import { listLanguages, setLanguage, t } from '../i18n/index.js'
import { store } from '../store.js'
import { platform } from '../platform/index.js'
import { plugins } from '../plugins/host.js'
import { ask, button, choices, confirmSheet, h, sheet, toast, toggle } from './dom.js'
import { icon } from './icons.js'
import { folderSettings } from './folders.js'
import { packSettings } from './translate.js'
import { openCloud } from './cloud.js'

export const applyAppearance = () => {
    const { appearance } = store.settings
    const dark = appearance === 'dark' || appearance === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    platform.setDark(appearance === 'auto' ? 'system' : appearance)
    platform.setBars(dark)
}

export const openSettings = ({ version, onLanguage }) => {
    let dialog
    const body = h('div.settings')
    const draw = () => body.replaceChildren(
        h('section', {}, h('h3', {}, t('settings.folders')), folderSettings(), h('p.hint', {}, t('settings.folders.hint'))),
        h('section', {}, h('h3', {}, t('settings.look')),
            choices(t('settings.theme'), ['auto', 'light', 'dark'].map(value => ({ value, label: t('appearance.' + value) })), store.settings.appearance, appearance => {
                store.set({ appearance })
                applyAppearance()
            }),
            choices(t('settings.language'), [{ value: 'auto', label: t('appearance.auto') }, ...listLanguages().map(({ code, name }) => ({ value: code, label: name }))], store.settings.language, language => {
                store.set({ language })
                setLanguage(language)
                onLanguage()
                dialog.panel.querySelector('h2').textContent = t('settings')
                draw()
            })),
        h('section', {}, h('button.menu-item.link', { type: 'button', onClick: () => { dialog.close(); openAdvanced() } }, icon('wrench'), h('span', {}, t('settings.advanced')), icon('right'))),
        h('p.hint.version', {}, `ReadExtra ${version}`))
    draw()
    dialog = sheet(t('settings'), body)
}

const openAdvanced = () => {
    const row = (name, label, hint, open) => h('button.menu-item.link.tall', { type: 'button', onClick: open }, icon(name), h('span', {}, label, h('small', {}, hint)), icon('right'))
    sheet(t('settings.advanced'), h('div.settings.links', {},
        row('translate', t('translate.packs'), t('translate.packs.about'), () => sheet(t('translate.packs'), h('div.settings', {}, h('p.hint', {}, t('translate.packs.hint')), packSettings()))),
        row('cloud', t('cloud'), t('cloud.short'), openCloud),
        row('plugin', t('plugin'), t('plugin.short'), openPlugins)))
}

const openPlugins = () => {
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
