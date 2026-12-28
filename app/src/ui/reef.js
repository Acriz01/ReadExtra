// A reef lives behind the library. The native drag target always owns the event.
// Coordinates and speeds in CSS pixels, a tail beat travels from peduncle to fin.
const TAU = Math.PI * 2
const { cos, sin, min, max } = Math
const clamp = (x, a, b) => max(a, min(b, x))
function fish(c, f, time, current) {
    const wave = sin(f.phase + time * 7.2) * (.35 + current * .65)
    c.save()
    c.translate(f.x, f.y + sin(time * 1.35 + f.phase) * 3)
    c.scale(f.dir * f.size, f.size)
    c.rotate(f.heading)
    const gold = f.kind === 0, tang = f.kind === 1
    const fin = tang ? '#ffcf27' : gold ? '#ffbd36' : '#fe791d'
    const dark = tang ? '#052467' : '#552927'
    const tail = -26 + 3 * wave
    c.fillStyle = fin
    c.beginPath()
    c.moveTo(-12, 0)
    c.quadraticCurveTo(-19, -3, tail, -10)
    c.quadraticCurveTo(tail + 6, wave * 2, tail, 10)
    c.quadraticCurveTo(-19, 4, -12, 0)
    c.fill()
    const skin = c.createLinearGradient(0, -14, 0, 13)
    skin.addColorStop(0, tang ? '#50ebf9' : '#ffe897')
    skin.addColorStop(.4, tang ? '#096bd6' : gold ? '#ffcb35' : '#f76d10')
    skin.addColorStop(.74, tang ? '#074fa5' : gold ? '#cf6813' : '#d64013')
    skin.addColorStop(1, '#fff1bb')
    c.fillStyle = skin
    c.beginPath()
    c.moveTo(-17, -.9)
    c.bezierCurveTo(-10, -6, -9, -13, 1, -14)
    c.quadraticCurveTo(15, -13, 20, 0)
    c.bezierCurveTo(11, 12, -2, 16, -13, 4)
    c.lineTo(-17, 1)
    c.closePath()
    c.fill()
    c.save()
    c.clip()
    if (tang) {
        c.strokeStyle = '#061939'
        c.lineWidth = 4
        c.beginPath(); c.moveTo(-15, 1); c.bezierCurveTo(7, -18, 13, -3, -6, -1); c.stroke()
    } else {
        for (const x of [-12, -1, 9]) {
            c.beginPath(); c.moveTo(x, -15); c.quadraticCurveTo(x - 5, -1, x + 1, 14)
            c.strokeStyle = dark; c.lineWidth = gold ? 2.5 : 7; c.stroke()
            if (!gold) { c.strokeStyle = '#fff9ea'; c.lineWidth = 4; c.stroke() }
        }
    }
    c.restore()
    c.fillStyle = fin
    c.beginPath(); c.moveTo(6, 0); c.lineTo(-3 - wave, 5 + 2 * wave); c.lineTo(-1, 0); c.fill()
    c.beginPath(); c.arc(13, -3, 2.4, 0, TAU); c.fillStyle = '#10132f'; c.fill()
    c.beginPath(); c.arc(13.7, -3.7, .8, 0, TAU); c.fillStyle = 'white'; c.fill()
    c.restore()
}

function grass(c, w, h, t, current) {
    for (let i = 0; i < 28; i++) {
        const right = i % 3 !== 0
        const x = right ? w - 5 - ((i * 23) % 125) : ((i * 17) % 83)
        const height = h * (.24 + (i * 7 % 13) / 36)
        const bend = sin(i + t * 1.5) * (15 + current * 20) + current * 40 * cos(t + i * .3)
        const tip = x + bend + 28 * sin(i)
        const c1 = x + 30 * cos(i + t) + bend * .35
        const c2 = tip - 28 * cos(t * 1.5 + i * .9)
        c.beginPath()
        c.moveTo(x, h)
        c.bezierCurveTo(c1 - 7, h - height * .44, c2 - 6, h - height * .8, tip, h - height)
        c.bezierCurveTo(c2 + 6, h - height * .8, c1 + 6, h - height * .44, x + 6, h)
        const green = c.createLinearGradient(x, h, tip, h - height)
        green.addColorStop(0, '#003c3c')
        green.addColorStop(1, ['#87ca68','#54ba88','#9bdf87','#318771'][i % 4])
        c.fillStyle = green; c.fill()
    }
}

export function startReef(library) {
    const layer = document.createElement('canvas')
    layer.className = 'reef-life'
    layer.setAttribute('aria-hidden', 'true')
    const ctx = layer.getContext('2d', { alpha: true })
    if (!ctx) return () => {}
    library.prepend(layer)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const controller = new AbortController()
    const listen = (el, type, fn) => el.addEventListener(type, fn, { capture: true, passive: true, signal: controller.signal })
    const school = Array.from({ length: 12 }, (_, i) => ({
        phase: i * 3.81, kind: i % 3, size: .4 + (i % 5) * .13,
        dir: i % 4 === 1 ? -1 : 1, heading: 0, velocity: 0,
    }))
    let w = 0, h = 0, last = 0, time = 0, raf, dragged = false, touch = false, energy = 0, px = 0, py = 0
    const draw = dt => {
        ctx.clearRect(0, 0, w, h)
        time += dt
        energy *= Math.exp(-dt * 1.6)
        const force = reduced.matches ? 0 : max(dragged ? .72 : 0, energy)
        grass(ctx, w, h, time, force)
        ctx.globalAlpha = .48
        for (let i = 0; i < 21; i++) {
            const y = h - (i * 109 + time * (7 + i % 6)) % (h + 10)
            ctx.beginPath(); ctx.arc((i * 197 % w) + sin(i + time) * 6, y, 1 + i % 3, 0, TAU)
            ctx.strokeStyle = '#edffff'; ctx.stroke()
        }
        ctx.globalAlpha = 1
        for (const f of school.slice(0, w < 620 ? 7 : 12)) {
            const wave = sin(time * .87 + f.phase)
            const local = force * clamp(1 - Math.hypot(px - f.x, py - f.y) / 390, 0, 1)
            const speed = (13 + 12 * f.size) * (1 + force * 3 + local * 3)
            f.phase += dt * force * 11
            f.velocity += ((f.y < py ? -1 : 1) * local * 115 + 7 * wave + .9 * (f.base - f.y) - f.velocity) * min(dt * 3, 1)
            f.x += dt * f.dir * speed
            if (f.x > w + 32) f.x = -32
            if (f.x < -32) f.x = w + 32
            f.y = clamp(f.y + f.velocity * dt, 58, h * .78)
            f.heading = clamp(f.velocity / speed, -.42, .42)
            fish(ctx, f, time, force)
        }
    }
    const tick = now => {
        if (now - last >= 32) { draw(min(.07, (now - last) / 1000)); last = now }
        raf = requestAnimationFrame(tick)
    }
    const refresh = () => {
        cancelAnimationFrame(raf)
        if (!w || !h || document.hidden || library.classList.contains('behind')) return
        draw(0)
        if (!reduced.matches) raf = requestAnimationFrame(tick)
    }
    const resize = () => {
        w = library.clientWidth; h = library.clientHeight
        const ratio = min(devicePixelRatio, 1.5, 2100 / max(1, w))
        layer.width = Math.round(w * ratio); layer.height = Math.round(h * ratio)
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        school.forEach((f, i) => {
            f.x = (.23 + (i * .327 % .71)) * w
            f.base = f.y = (.17 + i * .051 % .235) * h
        })
        refresh()
    }
    const splash = e => {
        if (!dragged && !touch) return
        const p = e.touches?.[0] ?? e
        px = p.clientX; py = p.clientY; energy = 1
    }
    const stop = () => { dragged = touch = false }
    listen(library, 'dragstart', e => { dragged = !!e.target.closest('.book'); splash(e) })
    listen(document, 'dragover', splash)
    listen(library, 'touchstart', e => { touch = !!e.target.closest('.book') })
    listen(library, 'touchmove', splash)
    for (const event of ['drop', 'dragend', 'touchend', 'touchcancel']) listen(document, event, stop)
    listen(window, 'blur', stop)
    listen(document, 'visibilitychange', refresh)
    listen(reduced, 'change', refresh)
    const visible = new MutationObserver(refresh)
    visible.observe(library, { attributes: true, attributeFilter: ['class'] })
    const observer = new ResizeObserver(resize)
    observer.observe(library)
    resize()
    return () => {
        controller.abort(); observer.disconnect(); visible.disconnect()
        cancelAnimationFrame(raf); layer.remove()
    }
}
