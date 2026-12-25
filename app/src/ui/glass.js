// Liquid glass: the rim of a glass surface bends what lies behind it, as the
// edge of a lens does. The browser shifts every pixel by an amount read from a
// small picture that is made here for the size and corners of each surface.
import { h } from './dom.js'

const FLOATING = '.bar .search, .bar .pill, .bar .only-narrow, .bar .show-side, .bar.selecting, .resume, .sheet, .menu, .toast, .popup, .panel, .reader-top, .reader-bottom, .speech-bar, .image-tools'
/** Thick glass bends far more, over a wider rim, and splits the light into colours. */
const KINDS = {
    thin: { surfaces: '.side-head, .nav-group, ' + FLOATING, least: 12, most: 26, curve: 1.7, power: 2.6, split: 0 },
    thick: { surfaces: '.side, ' + FLOATING, least: 20, most: 40, curve: 1.45, power: 3.3, split: .11 },
}
let kind = KINDS.thin
const SVG = 'http://www.w3.org/2000/svg'
const make = (name, attributes, ...children) => {
    const el = document.createElementNS(SVG, name)
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value)
    el.append(...children)
    return el
}

/** Red holds the shift to the side, green the shift up or down; grey means none. */
const lens = (w, height, radius, rim, curve) => {
    const by = Math.max(w, height) > 420 ? .5 : 1
    const canvas = h('canvas', { width: Math.max(2, Math.round(w * by)), height: Math.max(2, Math.round(height * by)) })
    const pen = canvas.getContext('2d'), picture = pen.createImageData(canvas.width, canvas.height), { data } = picture
    for (let py = 0, i = 0; py < canvas.height; py++) for (let px = 0; px < canvas.width; px++, i += 4) {
        const x = (px + .5) / by, y = (py + .5) / by
        // from the edge inwards, with rounded corners
        const cx = x < radius ? radius - x : x > w - radius ? w - radius - x : 0
        const cy = y < radius ? radius - y : y > height - radius ? height - radius - y : 0
        let deep, nx = 0, ny = 0
        if (cx && cy) { const far = Math.hypot(cx, cy); deep = radius - far; nx = -cx / far; ny = -cy / far }
        else {
            const left = x, right = w - x, top = y, bottom = height - y
            deep = Math.min(left, right, top, bottom)
            if (deep === left) nx = -1; else if (deep === right) nx = 1; else if (deep === top) ny = -1; else ny = 1
        }
        const bend = deep < rim ? (1 - Math.max(0, deep) / rim) ** curve : 0
        data[i] = 128 - nx * bend * 127
        data[i + 1] = 128 - ny * bend * 127
        data[i + 2] = 128
        data[i + 3] = 255
    }
    pen.putImageData(picture, 0, 0)
    return canvas.toDataURL()
}

const lenses = new Map()
const lensFor = (key, ...shape) => {
    const known = lenses.get(key) ?? lens(...shape)
    lenses.delete(key)
    lenses.set(key, known)
    if (lenses.size > 60) lenses.delete(lenses.keys().next().value)
    return known
}
let count = 0
const filters = new Map()
const defs = make('defs', {})
const holder = make('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, defs)

const bend = (scale, more) => make('feDisplacementMap', { in: 'SourceGraphic', in2: 'lens', scale: scale.toFixed(1), xChannelSelector: 'R', yChannelSelector: 'G', ...more })
// red, green and blue are bent by different amounts and put together again
const split = rim => [...[0, 1, 2].flatMap(i => [
    bend(rim * kind.power * (1 - i * kind.split), { result: `bent${i}` }),
    make('feColorMatrix', { in: `bent${i}`, type: 'matrix', values: [0, 1, 2].map(row => [0, 1, 2, 3, 4].map(column => column === i && row === i ? 1 : 0).join(' ')).join('  ') + '  0 0 0 1 0', result: `part${i}` }),
]), make('feBlend', { in: 'part0', in2: 'part1', mode: 'screen', result: 'two' }), make('feBlend', { in: 'two', in2: 'part2', mode: 'screen' })]

const fit = el => {
    const { offsetWidth: w, offsetHeight: height } = el
    if (!w || !height) return
    const style = getComputedStyle(el)
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, w / 2, height / 2)
    const key = `${w}x${height}x${radius}x${kind.most}`
    const known = filters.get(el)
    if (known?.key === key) return
    known?.filter?.remove()
    const rim = Math.min(Math.max(kind.least, radius), kind.most, height / 2), id = `glass-${++count}`
    const filter = make('filter', { id, x: 0, y: 0, width: w, height, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' },
        make('feImage', { href: lensFor(key, w, height, radius, rim, kind.curve), x: 0, y: 0, width: w, height, preserveAspectRatio: 'none', result: 'lens' }),
        ...kind.split ? split(rim) : [bend(rim * kind.power)])
    defs.append(filter)
    filters.set(el, { key, filter })
    el.style.setProperty('--bend', `url(#${id})`)
}

let sizes, changes, timer
const pending = new Set()
const soon = el => {
    pending.add(el)
    clearTimeout(timer)
    timer = setTimeout(() => { for (const el of pending) if (el.isConnected) fit(el); pending.clear() }, 60)
}
const watch = root => {
    for (const el of [root.matches?.(kind.surfaces) && root, ...root.querySelectorAll?.(kind.surfaces) ?? []]) if (el && !filters.has(el)) {
        filters.set(el, {})
        sizes.observe(el)
        fit(el)
    }
}
const forget = root => {
    for (const el of [root, ...root.querySelectorAll?.('*') ?? []]) if (filters.has(el) && !el.isConnected) {
        filters.get(el).filter?.remove()
        filters.delete(el)
        sizes.unobserve(el)
    }
}

// a light that follows the pointer across thick glass
const shine = e => {
    const el = e.target.closest?.(KINDS.thick.surfaces)
    if (!el) return
    const { left, top } = el.getBoundingClientRect()
    el.style.setProperty('--gx', e.clientX - left + 'px')
    el.style.setProperty('--gy', e.clientY - top + 'px')
}

/** 'thin', 'thick' or null. Bending costs a phone too much, so there the glass is only frosted. */
export const setGlass = want => {
    if (sizes && KINDS[want] === kind || !sizes && !want) return
    if (sizes) {
        removeEventListener('pointermove', shine)
        sizes.disconnect()
        changes.disconnect()
        sizes = changes = null
        for (const [el, { filter }] of filters) { filter?.remove(); el.style.removeProperty('--bend') }
        filters.clear()
        holder.remove()
    }
    if (!want) return
    kind = KINDS[want]
    if (kind === KINDS.thick) addEventListener('pointermove', shine, { passive: true })
    document.documentElement.append(holder)
    sizes = new ResizeObserver(entries => { for (const { target } of entries) soon(target) })
    changes = new MutationObserver(list => {
        for (const { addedNodes, removedNodes } of list) {
            for (const node of removedNodes) if (node.nodeType === 1) forget(node)
            for (const node of addedNodes) if (node.nodeType === 1) watch(node)
        }
    })
    changes.observe(document.body, { childList: true, subtree: true })
    watch(document.body)
}
