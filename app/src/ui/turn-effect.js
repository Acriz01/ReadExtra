// The page-turning effect: the old page folds away over the new one. The browser
// itself keeps the picture of the old page (view transitions), so this works the
// same for text, PDF and comics, however long a chapter is.
import { h } from './dom.js'

const LASTS = 520
const calm = matchMedia('(prefers-reduced-motion: reduce)')
let running = null

export const canTurn = () => !!document.startViewTransition && !calm.matches && !document.hidden

/**
 * Runs `go`, which shows the other page, and lets the paper move.
 * `forward`: the page is lifted at the right edge and laid to the left.
 * `spread`: two pages are shown, so the leaf comes to rest on the left one.
 * `onto`: false when a single page comes back over the one on screen.
 */
export const turnLeaf = async (page, go, { forward, spread, onto = true }) => {
    // somebody turning quickly does not want to wait for the paper
    if (running) { running.skipTransition(); running = null; return go() }
    const { left, top, width, height } = page.getBoundingClientRect()
    // which side of the leaf is the fold
    const mirrored = spread || onto ? !forward : forward
    const leaf = h(`div.turning-leaf${mirrored ? '.mirrored' : ''}`, { style: { left: left + 'px', top: top + 'px', width: (spread ? width / 2 : width) + 'px', height: height + 'px' } })
    const root = document.documentElement
    page.style.viewTransitionName = 'rx-page'
    root.classList.add('turning')
    root.classList.toggle('turning-back', !onto)
    const moves = []
    const clean = () => {
        // they would otherwise go on applying to the next page
        for (const each of moves) each.cancel()
        page.style.viewTransitionName = ''
        root.classList.remove('turning', 'turning-back')
        leaf.remove()
        if (running === job) running = null
    }
    const job = running = document.startViewTransition(async () => { page.after(leaf); await go() })
    job.finished.then(clean, clean)
    try { await job.ready } catch { return }
    const move = (part, keyframes) => moves.push(root.animate(keyframes, { duration: LASTS, easing: 'cubic-bezier(.45, .05, .3, 1)', fill: 'both', pseudoElement: `::view-transition-${part}` }))
    // The leaf stands with its fold where the paper bends and is uncovered from
    // there; all distances run evenly, so two pictures are enough for each part.
    const flap = spread ? width / 2 : width, way = spread ? width / 2 : width
    const at = x => ({ transform: `translate(${left + x}px, ${top}px)` })
    const uncovered = 'inset(0)', covered = mirrored ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)'
    const start = mirrored ? 0 : width - flap, end = mirrored ? way : width - flap - way
    if (spread || onto) {
        move('old(rx-page)', [{ clipPath: 'inset(0)' }, { clipPath: forward ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)' }])
        move('group(rx-leaf)', [{ ...at(start), opacity: 1 }, { opacity: 1, offset: spread ? .55 : .92 }, { ...at(end), opacity: 0 }])
        move('new(rx-leaf)', [{ clipPath: covered }, { clipPath: uncovered }])
    } else {
        // the page before comes back and is laid over the one on screen
        move('new(rx-page)', [{ clipPath: forward ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }])
        move('group(rx-leaf)', [{ ...at(end), opacity: 0 }, { opacity: 1, offset: .08 }, { ...at(start), opacity: 1 }])
        move('new(rx-leaf)', [{ clipPath: uncovered }, { clipPath: covered }])
    }
    await job.finished.catch(() => {})
}

/** One page pushes the other away sideways, for pages that cannot stand side by side. */
export const slidePage = async (page, go, forward) => {
    if (running) { running.skipTransition(); running = null; return go() }
    const root = document.documentElement, moves = []
    page.style.viewTransitionName = 'rx-page'
    root.classList.add('turning')
    const clean = () => {
        for (const each of moves) each.cancel()
        page.style.viewTransitionName = ''
        root.classList.remove('turning')
        if (running === job) running = null
    }
    const job = running = document.startViewTransition(go)
    job.finished.then(clean, clean)
    try { await job.ready } catch { return }
    const away = forward ? '-100%' : '100%', from = forward ? '100%' : '-100%', timing = { duration: 280, easing: 'cubic-bezier(.2, .6, .3, 1)', fill: 'both' }
    moves.push(root.animate({ translate: ['0', away] }, { ...timing, pseudoElement: '::view-transition-old(rx-page)' }),
        root.animate({ translate: [from, '0'] }, { ...timing, pseudoElement: '::view-transition-new(rx-page)' }))
    await job.finished.catch(() => {})
}
