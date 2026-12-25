// Moving pages by pulling them with the mouse, as a finger does on a phone.
// Pressing on letters still selects them; over text only a quick flick counts.
const FLICK = 320 // milliseconds

const overText = (doc, target, x, y) => {
    if (target.closest?.('img, svg, image, canvas, video')) return false
    const at = doc.caretPositionFromPoint?.(x, y)
    const node = at?.offsetNode ?? doc.caretRangeFromPoint?.(x, y)?.startContainer
    const offset = at?.offset ?? doc.caretRangeFromPoint?.(x, y)?.startOffset ?? 0
    if (node?.nodeType !== 3) return false
    const range = doc.createRange()
    range.setStart(node, Math.max(0, offset - 1))
    range.setEnd(node, Math.min(node.length, offset + 1))
    // the caret goes to the nearest letter, which may be far from the pointer
    return [...range.getClientRects()].some(r => x > r.left - 4 && x < r.right + 4 && y > r.top - 3 && y < r.bottom + 3)
}

/**
 * Watches a document (or an element). Calls come with pixels on the screen:
 * start(), move(dx, dy), end({ x, y, vx, vy, flick }). `start` may refuse.
 */
export const watchPull = (doc, target, { allowed = () => true, start, move, end }) => {
    let pull = null
    const listen = (name, run, options) => target.addEventListener(name, run, options)
    listen('pointerdown', e => {
        pull = null
        if (e.pointerType !== 'mouse' || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
        if (e.target.closest?.('a[href], button, input, select, textarea, audio, video') || !allowed(e)) return
        pull = { id: e.pointerId, text: overText(doc, e.target, e.clientX, e.clientY), x0: e.screenX, y0: e.screenY, x: e.screenX, y: e.screenY, t0: e.timeStamp, t: e.timeStamp, vx: 0, vy: 0, on: false }
    })
    listen('selectstart', e => { if (pull && !pull.text) e.preventDefault() })
    listen('dragstart', e => { if (pull && !e.target.closest?.('a[href]')) e.preventDefault() })
    listen('pointermove', e => {
        if (!pull || pull.text || e.pointerId !== pull.id) return
        if (!(e.buttons & 1)) { finish(e); return }
        if (!pull.on) {
            if (Math.hypot(e.screenX - pull.x0, e.screenY - pull.y0) < 7) return
            if (start?.() === false) { pull = null; return }
            pull.on = true
            const holder = target.documentElement ?? target
            try { holder.setPointerCapture(e.pointerId) } catch { /* the pointer is gone already */ }
            holder.style.cursor = 'grabbing'
        }
        const dx = e.screenX - pull.x, dy = e.screenY - pull.y, dt = Math.max(1, e.timeStamp - pull.t)
        pull.vx = .6 * dx / dt + .4 * pull.vx
        pull.vy = .6 * dy / dt + .4 * pull.vy
        Object.assign(pull, { x: e.screenX, y: e.screenY, t: e.timeStamp })
        move?.(dx, dy)
    })
    const finish = e => {
        const was = pull
        pull = null
        if (!was || e.pointerId !== was.id) return
        const x = e.screenX - was.x0, y = e.screenY - was.y0, took = e.timeStamp - was.t0
        if (was.on) {
            const holder = target.documentElement ?? target
            holder.style.cursor = ''
            const resting = e.timeStamp - was.t > 80
            end({ x, y, vx: resting ? 0 : was.vx, vy: resting ? 0 : was.vy })
        } else if (was.text && took < FLICK && Math.max(Math.abs(x), Math.abs(y)) > 70) {
            if (start?.() === false) return
            doc.getSelection()?.removeAllRanges()
            end({ x, y, vx: x / took, vy: y / took, flick: true })
        }
    }
    listen('pointerup', finish)
    listen('pointercancel', () => { pull = null })
}

/** Swiping with one finger where nothing follows it: tells 'left' or 'right', the side to go to. */
export const watchSwipe = (target, { allowed, swipe }) => {
    let from = null
    target.addEventListener('touchstart', e => {
        const { screenX: x, screenY: y } = e.touches[0]
        from = e.touches.length === 1 && allowed() ? { x, y } : null
    }, { passive: true })
    target.addEventListener('touchmove', e => {
        if (e.touches.length > 1) from = null
        // otherwise the browser may take the finger for scrolling and stop telling about it
        if (from && e.cancelable) e.preventDefault()
    }, { passive: false })
    target.addEventListener('touchend', e => {
        const was = from
        from = null
        if (!was) return
        const x = e.changedTouches[0].screenX - was.x, y = e.changedTouches[0].screenY - was.y
        if (Math.abs(x) > 40 && Math.abs(x) > Math.abs(y)) swipe(x < 0 ? 'right' : 'left')
    })
    target.addEventListener('touchcancel', () => { from = null })
}
