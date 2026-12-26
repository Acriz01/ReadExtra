// Opening a book: its cover comes to the middle, swings open, and the paper
// grows until it fills the window.
import { h } from './dom.js'

const LASTS = 720
const calm = matchMedia('(prefers-reduced-motion: reduce)')

/** `cover` is the cover on screen. Resolves when the paper hides everything behind it. */
export const openingEffect = (cover, paper) => {
    const box = cover?.getBoundingClientRect()
    if (!box?.width || calm.matches || document.hidden || box.bottom < 0 || box.top > innerHeight) return null
    const face = cover.cloneNode(true)
    // what lies on the cover in the library does not belong to the book
    for (const el of face.querySelectorAll('.read-bar, .fav, button, .pick, .cover-print')) el.remove()
    const picture = face.querySelector('img')
    if (picture) picture.loading = 'eager'
    // drawn at the size it has in the middle, so that the picture is sharp there
    const near = Math.min(innerHeight * .7 / box.height, innerWidth * .7 / box.width), small = 1 / near
    Object.assign(face.style, { position: 'absolute', left: 0, top: 0, width: box.width + 'px', height: box.height + 'px', margin: 0, transform: `scale(${near})`, transformOrigin: '0 0' })
    const wide = box.width * near, high = box.height * near
    const book = h('div.opening-book', { style: { left: (innerWidth - wide) / 2 + 'px', top: (innerHeight - high) / 2 + 'px', width: wide + 'px', height: high + 'px' } },
        h('div.opening-paper', { style: { background: paper } }), h('div.opening-face', {}, face, h('div.opening-inside')))
    const stage = h('div.opening', { 'aria-hidden': 'true' }, book)
    document.body.append(stage)
    cover.style.visibility = 'hidden'
    const x = box.left + box.width / 2 - innerWidth / 2, y = box.top + box.height / 2 - innerHeight / 2, full = Math.max(innerWidth / wide, innerHeight / high) * 1.06
    const timing = { duration: LASTS, fill: 'both' }
    const grow = book.animate([
        { transform: `translate(${x}px, ${y}px) scale(${small})`, easing: 'cubic-bezier(.3, .1, .25, 1)' },
        { transform: 'translate(0, 0) scale(1)', offset: .5, easing: 'cubic-bezier(.5, 0, .7, .4)' },
        { transform: `translate(0, 0) scale(${full})` }], timing)
    book.querySelector('.opening-face').animate([
        { transform: 'rotateY(0deg)', offset: 0 },
        { transform: 'rotateY(0deg)', offset: .32, easing: 'cubic-bezier(.4, 0, .4, 1)' },
        { transform: 'rotateY(-165deg)', offset: .92 },
        { transform: 'rotateY(-165deg)' }], timing)
    const done = grow.finished.catch(() => {}).then(() => { cover.style.visibility = '' })
    /** Takes the paper away again, once the reader stands behind it. */
    const leave = () => stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'both' }).finished.catch(() => {}).then(() => stage.remove())
    return { done, leave }
}
