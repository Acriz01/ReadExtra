// Small DOM helpers plus the overlays used everywhere: sheets, menus, toasts.
import { t } from '../i18n/index.js'
import { platform } from '../platform/index.js'
import { icon } from './icons.js'

export const h = (tag, props = {}, ...children) => {
    const [name, ...classes] = tag.split('.')
    const el = document.createElement(name || 'div')
    if (classes.length) el.className = classes.join(' ')
    for (const [key, value] of Object.entries(props ?? {})) {
        if (value == null || value === false) continue
        if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value)
        else if (key === 'style') for (const [name, v] of Object.entries(value)) name.startsWith('--') ? el.style.setProperty(name, v) : el.style[name] = v
        else if (key === 'dataset') Object.assign(el.dataset, value)
        else if (key in el && key !== 'list' && key !== 'role') el[key] = value
        else el.setAttribute(key, value === true ? '' : value)
    }
    el.append(...children.flat(3).filter(child => child != null && child !== false))
    return el
}

/** A button that always carries its name next to the icon. */
export const button = (iconName, label, onClick, props = {}) =>
    h('button.btn', { type: 'button', onClick, ...props, className: `btn ${props.className ?? ''}` },
        iconName && icon(iconName), h('span', {}, label))

export const iconButton = (iconName, label, onClick, props = {}) =>
    h('button.icon-btn', { type: 'button', title: label, 'aria-label': label, onClick, ...props }, icon(iconName))

// ---- things that Escape or the Android back button closes, newest first
const stack = []
export const pushLayer = close => {
    const layer = { close }
    stack.push(layer)
    return () => { const i = stack.indexOf(layer); if (i >= 0) stack.splice(i, 1) }
}
export const closeTopLayer = () => {
    const layer = stack.at(-1)
    if (!layer) return false
    layer.close()
    return true
}

export const narrow = () => innerWidth < 700 || innerHeight < 460
/** Phones and tablets, and very small windows: toolbars lie over the page. */
export const compact = () => document.documentElement.classList.contains('compact')

/** A panel over the page: at the bottom on phones, in the middle on computers. */
export const sheet = (title, content, { wide, onClose, footer } = {}) => {
    const before = document.activeElement
    const close = () => {
        if (!root.isConnected) return
        release()
        root.remove()
        onClose?.()
        before?.focus?.({ preventScroll: true })
    }
    const panel = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title.textContent ?? title, tabIndex: -1, className: `sheet${wide ? ' wide' : ''}` },
        h('header', {}, h('h2', {}, title), iconButton('x', t('close'), () => close())),
        h('div.sheet-body', {}, content), footer && h('footer', {}, footer))
    const root = h('div.scrim', { onClick: e => { if (e.target === root) close() } }, panel)
    const release = pushLayer(close)
    document.body.append(root)
    const field = panel.querySelector('[autofocus]')
    ;(field ?? panel).focus({ preventScroll: true })
    field?.select?.()
    return { close, panel }
}

/** Asks for one line of text; resolves to null when dismissed. */
export const ask = (title, { value = '', placeholder = '', action = t('ok'), type = 'text', hint, extra } = {}) => new Promise(resolve => {
    let done = false
    const input = h('input.field', { type, value, placeholder, autofocus: true })
    const finish = result => { done = true; dialog.close(); resolve(result) }
    const form = h('form', { onSubmit: e => { e.preventDefault(); if (input.value.trim()) finish(input.value) } },
        input, hint && h('p.hint', {}, hint), extra,
        h('div.actions', {}, h('button.btn', { type: 'button', onClick: () => finish(null) }, t('cancel')),
            h('button.btn.primary', { type: 'submit' }, action)))
    const dialog = sheet(title, form, { onClose: () => { if (!done) resolve(null) } })
})
export const confirmSheet = (title, text, action, { danger } = {}) => new Promise(resolve => {
    let done = false
    const finish = result => { done = true; dialog.close(); resolve(result) }
    const dialog = sheet(title, h('div', {}, text, h('div.actions', {},
        h('button.btn', { type: 'button', onClick: () => finish(false) }, t('cancel')),
        h('button.btn', { type: 'button', className: `btn primary${danger ? ' danger' : ''}`, onClick: () => finish(true) }, action))),
    { onClose: () => { if (!done) resolve(false) } })
})

/** items: { icon, label, run, checked } or null for a line. `at` is an event or an element. */
export const menu = (items, at, title) => {
    items = items.filter(item => item !== false && item !== undefined)
    const row = item => item === null ? h('hr') : h('button.menu-item', {
        type: 'button', className: `menu-item${item.danger ? ' danger' : ''}`, role: item.checked === undefined ? 'menuitem' : 'menuitemradio',
        'aria-checked': item.checked === undefined ? null : String(item.checked),
        onClick: () => { close(); item.run() },
    }, item.icon ? icon(item.icon) : h('i.icon'), h('span', {}, item.label), item.checked && icon('check', 'tick'))
    let close
    if (narrow()) {
        ({ close } = sheet(title ?? t('menu'), h('div.menu-list', { role: 'menu' }, items.map(row))))
        return
    }
    const list = h('div.menu', { role: 'menu' }, items.map(row))
    const root = h('div.menu-layer', { onPointerdown: e => { if (e.target === root) close() }, onContextmenu: e => { e.preventDefault(); close() } }, list)
    const release = pushLayer(() => close())
    close = () => { release(); root.remove() }
    document.body.append(root)
    const box = at instanceof Element ? at.getBoundingClientRect() : { left: at.clientX, bottom: at.clientY, right: at.clientX, top: at.clientY }
    const { width, height } = list.getBoundingClientRect()
    list.style.left = Math.max(8, Math.min(innerWidth - width - 8, at instanceof Element && box.right > innerWidth / 2 ? box.right - width : box.left)) + 'px'
    list.style.top = Math.max(8, box.bottom + height + 12 > innerHeight ? Math.max(8, box.top - height - 4) : box.bottom + 4) + 'px'
    list.querySelector('button')?.focus()
    list.addEventListener('keydown', e => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        if (!step) return
        e.preventDefault()
        const all = [...list.querySelectorAll('button')]
        all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus()
    })
}

let toastTimer
export const toast = (text, action, run) => {
    document.querySelector('.toast')?.remove()
    clearTimeout(toastTimer)
    const el = h('div.toast', { role: 'status' }, h('span', {}, text),
        action && h('button', { type: 'button', onClick: () => { el.remove(); run() } }, action))
    document.body.append(el)
    toastTimer = setTimeout(() => el.remove(), action ? 8000 : 3200)
}

/** A row of choices with written labels, used instead of drop-downs. */
export const choices = (label, options, value, onPick) => {
    const group = h('div.choices', { role: 'radiogroup', 'aria-label': label })
    const draw = current => group.replaceChildren(...options.map(({ value: v, label: text, style, className }) => h('button.choice', {
        type: 'button', role: 'radio', 'aria-checked': String(v === current), style, className: `choice ${className ?? ''}`,
        onClick: () => { draw(v); onPick(v) },
    }, text)))
    draw(value)
    return h('div.setting', {}, label && h('span.setting-label', {}, label), group)
}
export const stepper = (label, { value, min, max, step, format = v => v, onChange }) => {
    const out = h('output', {}, format(value))
    const change = by => () => {
        value = Math.max(min, Math.min(max, +(value + by).toFixed(2)))
        out.textContent = format(value)
        onChange(value)
    }
    return h('div.setting', {}, h('span.setting-label', {}, label), h('div.stepper', {},
        h('button', { type: 'button', 'aria-label': `${label} −`, onClick: change(-step) }, '−'), out,
        h('button', { type: 'button', 'aria-label': `${label} ＋`, onClick: change(step) }, '＋')))
}
export const toggle = (label, value, onChange, hint) => {
    const el = h('button.switch', {
        type: 'button', role: 'switch', 'aria-checked': String(value), 'aria-label': label.textContent ?? label,
        onClick: () => { value = !value; el.setAttribute('aria-checked', String(value)); onChange(value) },
    })
    return h('div.setting', {}, h('span.setting-label', {}, label, hint && h('small', {}, hint)), el)
}

export const copyText = async text => {
    try {
        if (platform.copy) await platform.copy(text)
        // it may also wait for ever instead of refusing
        else await Promise.race([navigator.clipboard.writeText(text), new Promise((_, refuse) => setTimeout(refuse, 700))])
    } catch {
        // some Android versions refuse the modern way
        const field = h('textarea', { value: text, style: { position: 'fixed', opacity: 0 } })
        document.body.append(field)
        field.select()
        document.execCommand('copy')
        field.remove()
    }
    toast(t('copied'))
}
