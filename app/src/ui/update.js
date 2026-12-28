import releases from '../../../desktop/releases.cjs'
import { platform } from '../platform/index.js'
import { t } from '../i18n/index.js'
import { h, button, sheet } from './dom.js'
import { icon } from './icons.js'

const android = platform.kind === 'android'
const mb = n => (n / 1000000).toFixed(1) + ' MB'
let active
platform.onUpdateProgress?.(data => active?.(data))

async function check(current) {
    if (!android) return platform.checkUpdate()
    const { status, data } = await platform.request({ url: releases.API, headers: releases.headers })
    if (status !== 200) throw new Error([403, 429].includes(status) ? 'limit' : 'network')
    return releases.selectRelease(JSON.parse(new TextDecoder().decode(data)), current, 'android')
}

export function openUpdate(current) {
    const status = h('p', { role: 'status', 'aria-live': 'polite' })
    const detail = h('div.update-detail')
    const actions = h('div.actions')
    const version = h('strong', {}, 'ReadExtra ' + current)
    const bar = h('progress', { max: 1, hidden: true, 'aria-label': t('info.progress') })
    let downloading = false, closed = false
    const { close } = sheet(h('span.with-icon', {}, icon('refresh'), t('update.check')),
        h('div.update', {}, version, status, bar, detail, actions), { onClose: () => {
            closed = true
            active = null
            if (downloading) platform.cancelUpdate()
        } })
    const primary = (name, text, run) => button(name, text, run, { className: 'primary' })
    const cancel = () => button(null, t('cancel'), close)
    const page = () => button(null, 'GitHub Releases', () => platform.openExternal(releases.PAGE))

    const fail = (error, checking) => {
        if (closed) return
        const key = String(error?.message ?? error).split(': ').pop()
        const texts = {
            limit: 'update.limit', asset: 'update.asset', verify: 'update.verify', permission: 'update.permission',
            install: 'update.failed', storage: 'update.storage', cancelled: 'update.cancelled', exists: 'update.exists',
            network: 'error.network', busy: 'update.busy',
        }
        status.textContent = t(texts[key] ?? (checking ? 'error.network' : 'update.failed'))
        bar.hidden = true
        actions.replaceChildren(page(), primary('refresh', t('update.check'), start))
    }
    const ready = path => {
        bar.hidden = true
        status.textContent = t('update.ready')
        detail.replaceChildren(h('p.hint', {}, path))
        actions.replaceChildren(button('folder', t('update.show'), platform.showUpdate),
            primary('refresh', t('update.restart'), platform.restartUpdate))
    }
    const install = async offer => {
        actions.replaceChildren(cancel())
        try {
            if (android) {
                status.textContent = t('update.allow')
                await platform.allowUpdate()
                if (closed) return
            }
            downloading = true
            status.textContent = t('source.downloading')
            bar.hidden = false
            bar.value = 0
            active = ({ done, stage }) => {
                if (stage === 'confirm' || stage === 'unpack') {
                    bar.hidden = true
                    status.textContent = stage === 'confirm' ? t('update.confirm') : t('update.unpack')
                    if (stage === 'confirm') { downloading = false; actions.replaceChildren() }
                } else if (Number.isFinite(done)) {
                    bar.value = done / offer.size
                    status.textContent = t('source.downloading') + ' ' + Math.floor(100 * bar.value) + '%'
                }
            }
            const result = await platform.installUpdate(offer)
            if (closed) return
            if (android) { downloading = false; close() }
            else ready(result.path)
        } catch (error) { fail(error, false) }
        finally { downloading = false; if (!closed) active = null }
    }
    async function start() {
        version.textContent = 'ReadExtra ' + current
        detail.replaceChildren()
        status.textContent = t('translate.checking') + ' GitHub Releases'
        bar.hidden = false
        bar.removeAttribute('value')
        actions.replaceChildren(cancel())
        try {
            const offer = await check(current)
            if (closed) return
            bar.hidden = true
            if (!offer) {
                status.textContent = t('update.latest')
                actions.replaceChildren(page(), primary('check', t('close'), close))
                return
            }
            version.textContent += ' → ' + offer.version
            if (offer.ready) return ready(offer.path)
            status.textContent = (offer.preview ? t('update.preview') : t('update.available')) + ' · ' + mb(offer.size)
            if (offer.notes) detail.append(h('p.update-notes', {}, offer.notes))
            detail.append(h('p.hint', {}, android ? t('update.android') : t('update.desktop')))
            actions.replaceChildren(cancel(), primary('download', t('update.install'), () => install(offer)))
        } catch (error) { fail(error, true) }
    }
    start()
}

