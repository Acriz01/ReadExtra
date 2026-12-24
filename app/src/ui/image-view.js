// A picture from the book, as large as the window, to zoom into and move around.
import { t } from '../i18n/index.js'
import { button, h } from './dom.js'

const MAX = 8

export const openImage = (host, src, onClose) => {
    const img = h('img', { src, alt: '', draggable: false })
    const stage = h('div.stage', {}, img)
    let scale = 1, x = 0, y = 0, moved = false
    const pointers = new Map()
    const draw = () => {
        // the picture cannot be pushed out of sight
        const { width, height } = stage.getBoundingClientRect()
        const freeX = Math.max(0, (img.offsetWidth * scale - width) / 2), freeY = Math.max(0, (img.offsetHeight * scale - height) / 2)
        x = Math.min(freeX, Math.max(-freeX, x))
        y = Math.min(freeY, Math.max(-freeY, y))
        img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
        el.classList.toggle('zoomed', scale > 1)
    }
    /** Zooms while the spot under the finger or pointer stays where it is. */
    const zoom = (factor, clientX, clientY) => {
        const box = stage.getBoundingClientRect(), next = Math.min(MAX, Math.max(1, scale * factor))
        const px = (clientX ?? box.left + box.width / 2) - box.left - box.width / 2, py = (clientY ?? box.top + box.height / 2) - box.top - box.height / 2
        x = px - (px - x) * next / scale
        y = py - (py - y) * next / scale
        scale = next
        draw()
    }
    const close = () => {
        removeEventListener('resize', fit)
        el.remove()
        onClose?.()
    }
    const fit = () => {
        const box = stage.getBoundingClientRect(), { naturalWidth: w, naturalHeight: h } = img
        if (!w || !box.width) return
        // small pictures are enlarged too, but not until they are only squares
        const size = Math.min(box.width / w, box.height / h, 4)
        img.style.width = `${w * size}px`
        img.style.height = `${h * size}px`
        draw()
    }
    const spread = () => { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
    stage.addEventListener('pointerdown', e => {
        if (!pointers.size) moved = false
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        stage.setPointerCapture(e.pointerId)
    })
    stage.addEventListener('pointermove', e => {
        const old = pointers.get(e.pointerId)
        if (!old) return
        const before = pointers.size === 2 && spread()
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (Math.hypot(e.clientX - old.x, e.clientY - old.y) > 2 || pointers.size > 1) moved = true
        if (before) {
            const after = spread()
            x += after.x - before.x
            y += after.y - before.y
            zoom(after.d / (before.d || 1), after.x, after.y)
        } else if (scale > 1) {
            x += e.clientX - old.x
            y += e.clientY - old.y
            draw()
        }
    })
    let last = 0
    const up = e => {
        pointers.delete(e.pointerId)
        if (moved || pointers.size) return
        // twice: zoom in or out; once beside the picture: close
        if (Date.now() - last < 320) { last = 0; return scale > 1 ? zoom(1 / scale) : zoom(2.5, e.clientX, e.clientY) }
        last = Date.now()
        const box = img.getBoundingClientRect()
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close()
    }
    stage.addEventListener('pointerup', up)
    stage.addEventListener('pointercancel', e => pointers.delete(e.pointerId))
    stage.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY / 650), e.clientX, e.clientY) }, { passive: false })
    const el = h('div.image-view', { role: 'dialog', 'aria-label': t('image') }, stage, h('div.image-tools', {},
        button('minus', t('image.smaller'), () => zoom(1 / 1.5)), button('plus', t('image.larger'), () => zoom(1.5)), button('x', t('close'), close)))
    host.append(el)
    img.addEventListener('load', fit)
    img.addEventListener('error', close)
    addEventListener('resize', fit)
    if (img.complete) fit()
    return { close, zoom }
}
