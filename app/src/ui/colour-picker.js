// A small colour picker that looks and works the same on every system.
import { t } from '../i18n/index.js'
import { fromHSV, isColour, toHSV } from '../text/colour.js'
import { h } from './dom.js'

/** `onInput` runs while the colour is being chosen, with '#rrggbb'. */
export const colourPicker = (value, onInput) => {
    let now = toHSV(value)
    const knob = h('i.knob')
    const field = h('div.colour-field', { tabIndex: 0, role: 'slider', 'aria-label': t('colour.shade') }, knob)
    const hue = h('input.colour-hue', { type: 'range', min: 0, max: 359, value: Math.round(now.h), 'aria-label': t('colour.hue') })
    const code = h('input.field.colour-code', { value, maxLength: 7, spellcheck: false, autocomplete: 'off', 'aria-label': t('colour.code') })
    const draw = typing => {
        const colour = fromHSV(now)
        field.style.backgroundColor = fromHSV({ h: now.h, s: 1, v: 1 })
        Object.assign(knob.style, { left: now.s * 100 + '%', top: (1 - now.v) * 100 + '%', background: colour })
        field.setAttribute('aria-valuetext', colour)
        if (!typing) code.value = colour
        return colour
    }
    let frame
    const changed = typing => {
        const colour = draw(typing)
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => onInput(colour))
    }
    const pick = e => {
        const box = field.getBoundingClientRect(), part = (at, from, size) => Math.max(0, Math.min(1, (at - from) / size))
        now.s = part(e.clientX, box.left, box.width)
        now.v = 1 - part(e.clientY, box.top, box.height)
        changed()
    }
    field.addEventListener('pointerdown', e => { field.setPointerCapture(e.pointerId); pick(e) })
    field.addEventListener('pointermove', e => { if (field.hasPointerCapture(e.pointerId)) pick(e) })
    field.addEventListener('keydown', e => {
        const step = { ArrowLeft: [-.03, 0], ArrowRight: [.03, 0], ArrowUp: [0, .03], ArrowDown: [0, -.03] }[e.key]
        if (!step) return
        e.preventDefault()
        e.stopPropagation()
        now.s = Math.max(0, Math.min(1, now.s + step[0]))
        now.v = Math.max(0, Math.min(1, now.v + step[1]))
        changed()
    })
    hue.addEventListener('input', () => { now.h = Number(hue.value); changed() })
    code.addEventListener('input', () => {
        const colour = '#' + code.value.trim().replace(/^#/, '')
        if (!isColour(colour)) return
        now = toHSV(colour)
        hue.value = Math.round(now.h)
        changed(true)
    })
    draw()
    return h('div.colour-picker', {}, field, h('div.colour-row', {}, hue, code))
}
