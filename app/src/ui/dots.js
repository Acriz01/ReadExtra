// Dot matrix: figures made of dots, and the dotted picture behind the glass.
import { h } from './dom.js'

// 5 × 7 letters, one number per row, the leftmost dot is 16
const FONT = {
    0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14],
    4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
    8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12], '%': [24, 25, 2, 4, 8, 19, 3], '<': [2, 4, 8, 16, 8, 4, 2],
    R: [30, 17, 17, 30, 20, 18, 17], E: [31, 16, 16, 30, 16, 16, 31], a: [0, 0, 14, 1, 15, 17, 15], d: [1, 1, 13, 19, 17, 17, 15],
    e: [0, 0, 14, 17, 31, 16, 14], r: [0, 0, 22, 25, 16, 16, 16], t: [8, 8, 28, 8, 8, 9, 6], x: [0, 0, 17, 10, 4, 10, 17],
}
const SVG = 'http://www.w3.org/2000/svg'

/** Text drawn with dots; readers of the screen get the plain text. */
export const dotText = (text, small) => {
    const letters = [...String(text)]
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', `0 0 ${letters.length * 6 - 1} 7`)
    svg.setAttribute('class', small ? 'dot-text small' : 'dot-text')
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', text)
    let path = ''
    letters.forEach((letter, i) => FONT[letter]?.forEach((row, y) => {
        for (let x = 0; x < 5; x++) if (row & 16 >> x) path += small ? `M${i * 6 + x + .04} ${y + .04}h.92v.92h-.92z` : `M${i * 6 + x + .02} ${y + .5}a.48.48 0 1 0 .96 0a.48.48 0 1 0-.96 0`
    }))
    const shape = document.createElementNS(SVG, 'path')
    shape.setAttribute('d', path)
    svg.append(shape)
    return svg
}

const calm = matchMedia('(prefers-reduced-motion: reduce)')

/**
 * The cover of the book being read, printed large in dots behind the library.
 * The picture stands still; only the dots around the pointer swell a little.
 */
export class DotField {
    el = h('canvas.dot-field', { 'aria-hidden': 'true' })
    #pen = this.el.getContext('2d')
    #still = document.createElement('canvas')
    #source = null
    #key = ''
    #dots = []
    #columns = 0
    #step = 14
    #heat = new Map()
    #running = false
    #pointer = null
    #waves = []
    #on = false

    constructor() {
        let timer
        new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => this.#draw(), 80) }).observe(this.el)
        addEventListener('pointermove', e => { if (this.#awake && e.pointerType === 'mouse') { this.#pointer = { x: e.clientX, y: e.clientY }; this.#run() } }, { passive: true })
        addEventListener('pointerdown', e => { if (this.#awake) { this.#waves.push({ x: e.clientX, y: e.clientY, at: performance.now() }); this.#run() } }, { passive: true })
        document.addEventListener('pointerleave', () => { this.#pointer = null })
    }
    get #awake() { return this.#on && !calm.matches && !this.resting }
    set on(value) {
        if (this.#on === value) return
        this.#on = value
        this.#draw()
    }
    /** `url` is a cover picture, or null for a plain field in the colour of the app. */
    show(url) {
        if (url === this.#key) return
        this.#key = url
        if (!url) { this.#source = null; return this.#draw() }
        const image = new Image()
        image.onload = () => { if (this.#key === url) { this.#source = image; this.#draw(true) } }
        image.onerror = () => { if (this.#key === url) { this.#source = null; this.#draw() } }
        image.src = url
    }
    redraw() { this.#draw() }

    #draw(fade) {
        const { clientWidth: w, clientHeight: height } = this.el
        if (!this.#on || !w || !height) return
        const scale = Math.min(2, devicePixelRatio || 1)
        for (const canvas of [this.el, this.#still]) { canvas.width = w * scale; canvas.height = height * scale }
        const dark = document.documentElement.dataset.theme === 'dark'
        const step = this.#step = 12
        const columns = this.#columns = Math.ceil(w / step) + 1, rows = Math.ceil(height / step) + 1
        const colours = this.#sample(columns, rows, dark)
        const pen = this.#still.getContext('2d')
        pen.setTransform(scale, 0, 0, scale, 0, 0)
        const { data } = colours, count = data.length / 4
        const at = n => [data[n * 4], data[n * 4 + 1], data[n * 4 + 2]]
        const lights = Array.from({ length: count }, (_, n) => { const [r, g, b] = at(n); return (r * .3 + g * .59 + b * .11) / 255 })
        // a soft wash of the same picture, so that the glass has colour to bend
        const wash = new ImageData(new Uint8ClampedArray(data), columns, rows)
        if (!dark) for (let n = 0; n < count; n++) {
            // the pure colour of each spot in a light tone, whatever the cover is like
            const rgb = at(n), most = Math.max(...rgb, 1)
            for (let k = 0; k < 3; k++) wash.data[n * 4 + k] = [240, 243, 247][k] * .84 + rgb[k] / most * 255 * .16
        }
        const small = h('canvas', { width: columns, height: rows })
        small.getContext('2d').putImageData(wash, 0, 0)
        pen.fillStyle = '#12171d'
        pen.fillRect(0, 0, w, height)
        pen.globalAlpha = dark ? .34 : 1
        pen.imageSmoothingQuality = 'high'
        pen.filter = 'blur(24px)'
        pen.drawImage(small, -40, -40, w + 80, height + 80)
        pen.filter = 'none'
        pen.globalAlpha = 1
        // the darkest and lightest parts of any cover use the whole range of
        // sizes, and what most of the cover looks like becomes the quiet part
        const sorted = [...lights].sort((a, b) => a - b), pick = part => sorted[Math.floor((count - 1) * part)]
        const low = pick(.04), range = Math.max(.12, pick(.96) - low), mostlyDark = (pick(.5) - low) / range < .5
        this.#dots = lights.map((light, n) => {
            const level = Math.max(0, Math.min(1, (light - low) / range)), rgb = at(n)
            const size = ((mostlyDark ? level : 1 - level) ** 1.2 * .32 + .07) * step
            // dark enough to show on a light page, light enough to shine at night
            const tone = dark ? rgb.map(v => v + (255 - v) * Math.max(0, .62 - light)) : rgb.map(v => v * Math.min(1, .5 / Math.max(light, .01)))
            return { x: n % columns * step, y: Math.floor(n / columns) * step, size, colour: `rgb(${tone.map(Math.round).join(' ')} / ${dark ? .5 : .34})` }
        })
        for (const dot of this.#dots) this.#dot(pen, dot, dot.size)
        this.#heat.clear()
        this.#pen.setTransform(1, 0, 0, 1, 0, 0)
        this.#pen.drawImage(this.#still, 0, 0)
        if (fade && !calm.matches) this.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' })
    }
    #dot(pen, { x, y, colour }, size) {
        pen.fillStyle = colour
        pen.beginPath()
        pen.arc(x, y, size, 0, 7)
        pen.fill()
    }
    #sample(columns, rows, dark) {
        const small = document.createElement('canvas')
        small.width = columns; small.height = rows
        const pen = small.getContext('2d', { willReadFrequently: true })
        const image = this.#source
        if (image) {
            const { naturalWidth: iw, naturalHeight: ih } = image, by = Math.max(columns / iw, rows / ih)
            pen.imageSmoothingQuality = 'high'
            pen.filter = 'saturate(1.6)'
            pen.drawImage(image, (columns - iw * by) / 2, (rows - ih * by) * .35, iw * by, ih * by)
        } else {
            const shade = pen.createLinearGradient(0, 0, columns, rows)
            const stops = dark ? ['#1d3a5c', '#2f5f58', '#5b3140'] : ['#5f86b3', '#a9c3c0', '#c79aa0']
            stops.forEach((colour, i) => shade.addColorStop(i / 2, colour))
            pen.fillStyle = shade
            pen.fillRect(0, 0, columns, rows)
        }
        return pen.getImageData(0, 0, columns, rows)
    }

    // ---- the few dots that move
    #run() {
        if (this.#running) return
        this.#running = true
        const frame = now => {
            const busy = this.#awake && this.#frame(now)
            if (busy) requestAnimationFrame(frame)
            else this.#running = false
        }
        requestAnimationFrame(frame)
    }
    #near(x, y, reach, run) {
        const step = this.#step
        for (let row = Math.max(0, Math.floor((y - reach) / step)); row <= (y + reach) / step; row++)
            for (let column = Math.max(0, Math.floor((x - reach) / step)); column <= Math.min(this.#columns - 1, (x + reach) / step); column++) {
                const i = row * this.#columns + column, dot = this.#dots[i]
                if (dot) run(i, Math.hypot(dot.x - x, dot.y - y))
            }
    }
    #frame(now) {
        const wanted = new Map()
        const want = (i, heat) => { if (heat > .02) wanted.set(i, Math.max(wanted.get(i) ?? 0, heat)) }
        if (this.#pointer) this.#near(this.#pointer.x, this.#pointer.y, 96, (i, far) => want(i, Math.max(0, 1 - far / 96) ** 1.6))
        this.#waves = this.#waves.filter(wave => now - wave.at < 900)
        for (const wave of this.#waves) {
            const age = (now - wave.at) / 900, ring = age * 340
            this.#near(wave.x, wave.y, ring + 30, (i, far) => want(i, Math.max(0, 1 - Math.abs(far - ring) / 28) * (1 - age)))
        }
        let moving = this.#waves.length > 0
        for (const i of wanted.keys()) if (!this.#heat.has(i)) this.#heat.set(i, 0)
        const pen = this.#pen, step = this.#step, scale = this.el.width / this.el.clientWidth
        pen.setTransform(scale, 0, 0, scale, 0, 0)
        const drawn = []
        for (const [i, heat] of this.#heat) {
            const goal = wanted.get(i) ?? 0, next = heat + (goal - heat) * .2
            if (Math.abs(goal - next) > .01) moving = true
            const dot = this.#dots[i]
            pen.drawImage(this.#still, (dot.x - step / 2) * scale, (dot.y - step / 2) * scale, step * scale, step * scale, dot.x - step / 2, dot.y - step / 2, step, step)
            if (goal || next > .02) { this.#heat.set(i, next); drawn.push([dot, next]) } else this.#heat.delete(i)
        }
        for (const [dot, heat] of drawn) this.#dot(pen, dot, Math.min(step * .5, dot.size + heat * step * .2))
        return moving
    }
}
