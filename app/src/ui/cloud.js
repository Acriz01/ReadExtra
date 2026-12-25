// 設定 → 進階 → 備份與同步
import { t, language } from '../i18n/index.js'
import { platform } from '../platform/index.js'
import { cloud } from '../cloud/index.js'
import { button, choices, confirmSheet, h, sheet, toast } from './dom.js'
import { icon } from './icons.js'

const GUIDE = 'https://console.cloud.google.com/auth/clients'
const when = time => new Date(time).toLocaleString(language(), { dateStyle: 'medium', timeStyle: 'short' })
export const cloudError = error => {
    const known = { expired: 'cloud.expired', scope: 'cloud.scope', refused: 'cloud.refused' }[error?.code]
    return known ? t(known) : t('cloud.failed', { e: error?.message ?? error })
}

export const openCloud = () => {
    const body = h('div.settings')
    const canFolder = !!platform.cloudFolder
    let waiting = false

    const googleBox = () => {
        const { drive } = cloud
        if (drive.connected) return h('div.folder-row', {}, icon('cloud'), h('span', {}, drive.account.email || t('cloud.connected')),
            button(null, t('cloud.disconnect'), async () => { await drive.disconnect(); cloud.set({ mode: 'off' }); draw() }))
        const parts = []
        if (!drive.client) {
            const id = h('input.field', { autocomplete: 'off', spellcheck: false, placeholder: '….apps.googleusercontent.com' }), secret = h('input.field', { autocomplete: 'off', spellcheck: false })
            parts.push(h('form.plugin-form', { onSubmit: e => {
                e.preventDefault()
                if (!id.value.trim()) return
                drive.account = { id: id.value.trim(), secret: secret.value.trim() }
                drive.save(drive.account)
                draw()
            } }, h('p.hint', {}, t('cloud.client.hint')), h('label', {}, t('cloud.client.id'), id), h('label', {}, t('cloud.client.secret'), secret),
            h('div.actions.left', {}, h('button.btn.primary', { type: 'submit' }, t('save')), button('next', t('cloud.client.open'), () => platform.openExternal(GUIDE)))))
        } else if (waiting) parts.push(h('p', {}, t('cloud.waiting')), button('x', t('cancel'), () => platform.cancelSignIn()))
        else parts.push(button('cloud', t('cloud.connect'), async () => {
            waiting = true
            draw()
            try {
                await drive.connect(t('cloud.return'))
                toast(t('cloud.connected'))
                if (cloud.settings.mode !== 'off') cloud.soon(100)
            } catch (error) { if (error.message !== 'cancelled') toast(cloudError(error)) }
            waiting = false
            draw()
        }, { className: 'primary' }))
        return h('div', {}, parts)
    }
    const folderBox = () => h('div.folder-list', {}, cloud.settings.folder && h('div.folder-row', {}, icon('folder'), h('span', {}, cloud.settings.folder)),
        button('folder', t(cloud.settings.folder ? 'cloud.folder.change' : 'cloud.folder.choose'), async () => {
            const [folder] = await platform.pickFolders(t('cloud.folder.choose'))
            if (!folder) return
            cloud.set({ folder })
            draw()
            if (cloud.ready) cloud.soon(100)
        }), h('p.hint', {}, t('cloud.folder.hint')))

    const draw = () => {
        // without a Google number of its own, the folder is the way that simply works
        const { mode, where = canFolder && !cloud.drive.client ? 'folder' : 'google', done } = cloud.settings
        body.replaceChildren(...[
            h('p.caution', {}, icon('warn'), h('span', {}, t('cloud.early'))),
            h('p.hint', {}, t('cloud.about')),
            h('section', {}, choices(t('cloud.mode'), ['off', 'backup', 'sync'].map(value => ({ value, label: t('cloud.' + value) })), mode, value => {
                cloud.set({ mode: value, where })
                draw()
                if (cloud.ready) cloud.soon(100)
            }), mode !== 'off' && h('p.hint', {}, t(mode === 'sync' ? 'cloud.sync.hint' : 'cloud.backup.hint'))),
            mode !== 'off' && h('section', {},
                canFolder && choices(t('cloud.where'), ['google', 'folder'].map(value => ({ value, label: t('cloud.where.' + value) })), where, value => { cloud.set({ where: value }); draw() }),
                where === 'folder' && canFolder ? folderBox() : googleBox()),
            cloud.ready && h('section', {},
                h('p', { className: cloud.error ? 'error' : 'hint', role: 'status' }, cloud.busy ? t('cloud.busy') : cloud.error ? cloudError(cloud.error) : done ? t('cloud.done', { time: when(done) }) : t('cloud.never')),
                h('div.actions.left', {}, button('refresh', t('cloud.now'), () => cloud.run().then(() => toast(t('cloud.finished')), () => {}), { disabled: cloud.busy }),
                    button('history', t('cloud.restore'), restore))),
        ].filter(Boolean))
    }
    const restore = async () => {
        let list
        try { list = await cloud.backups() } catch (error) { return toast(cloudError(error)) }
        const choose = async file => {
            if (!await confirmSheet(t('cloud.restore'), h('p', {}, t('cloud.restore.ask', { time: when(file.time) })), t('cloud.restore.do'))) return
            picker.close()
            try {
                const { count, total, undo } = await cloud.restore(file.name)
                toast(t('cloud.restored', { n: count, all: total }), t('undo'), undo)
            } catch (error) { toast(cloudError(error)) }
        }
        const picker = sheet(t('cloud.restore'), list.length ? h('div.menu-list', {}, list.map(file => h('button.menu-item', { type: 'button', onClick: () => choose(file) },
            icon(file.sync ? 'refresh' : 'history'), h('span', {}, when(file.time), h('small.inline', {}, '　', t(file.own ? 'cloud.this' : 'cloud.other'), file.sync ? `（${t('cloud.sync')}）` : ''))))) : h('p.hint', {}, t('cloud.none')))
    }
    draw()
    cloud.addEventListener('change', draw)
    sheet(t('cloud'), body, { onClose: () => { cloud.removeEventListener('change', draw); if (waiting) platform.cancelSignIn() } })
}
