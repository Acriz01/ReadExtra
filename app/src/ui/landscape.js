import { platform } from '../platform/index.js'
import { t } from '../i18n/index.js'
import { h, button, toast } from './dom.js'
import { pickImage } from './edit-book.js'
import { beachLight } from './daylight.js'
import { startReef } from './reef.js'

const root = document.documentElement
let timer, stopReef, library
const refreshBeach = () => {
    clearTimeout(timer)
    if (root.dataset.style !== 'beach') { delete root.dataset.light; return }
    const now = new Date()
    root.dataset.light = beachLight(now.getHours())
    // Re-check at the next minute, including clock and time zone corrections.
    if (!document.hidden) timer = setTimeout(refreshBeach, 60010 - now.getSeconds() * 1000 - now.getMilliseconds())
}

export function showLandscape(element) {
    if (element) library = element
    refreshBeach()
    const { style } = root.dataset
    if (style === 'custom') loadPhoto()
    if (library && style === 'reef' && !stopReef) stopReef = startReef(library)
    if (stopReef && style !== 'reef') { stopReef(); stopReef = null }
}
document.addEventListener('visibilitychange', refreshBeach)
window.addEventListener('pageshow', refreshBeach)

// Keep the picture separate from settings and cloud sync. Never store its path.
// Decode and re-encode once, so no location metadata or active image data survives.
const file = 'wallpaper.json'
let photo, loading, pictureURL
const defaults = () => ({ image: '', brightness: 90, x: 50, y: 50 })
const clip = (n, min, max) => Math.max(min, Math.min(max, n))
const apply = () => {
    root.style.setProperty('--photo-light', String(photo.brightness / 100))
    root.style.setProperty('--photo-at', photo.x + '% ' + photo.y + '%')
}
const showPhoto = () => {
    if (pictureURL) URL.revokeObjectURL(pictureURL)
    pictureURL = null
    root.style.removeProperty('--photo')
    if (photo.image) {
        const raw = atob(photo.image.split(',')[1])
        const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
        pictureURL = URL.createObjectURL(new Blob([bytes], { type: photo.image.split(';')[0].slice(5) }))
        root.style.setProperty('--photo', 'url("' + pictureURL + '")')
    }
    apply()
}
function loadPhoto() {
    return loading ??= (async () => {
        const saved = await platform.load(file).catch(() => null)
        photo = defaults()
        if (saved && /^data:image\/(webp|jpeg|png);base64,[\w+/]+=*$/.test(saved.image)) {
            photo.image = saved.image
            for (const key of ['x', 'y', 'brightness']) if (Number.isFinite(saved[key]))
                photo[key] = clip(saved[key], key === 'brightness' ? 35 : 0, key === 'brightness' ? 120 : 100)
        }
        try { showPhoto() } catch { photo = defaults(); showPhoto() }
    })()
}
const save = next => {
    try {
        if (platform.save(file, next) !== false) { photo = next; return true }
    } catch { /* device storage full */ }
    toast(t('wall.failed'))
    return false
}
const encode = async blob => {
    const source = await createImageBitmap(blob)
    try {
        const scale = Math.min(1, 2560 / Math.max(source.width, source.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(source.width * scale))
        canvas.height = Math.max(1, Math.round(source.height * scale))
        const ctx = canvas.getContext('2d', { alpha: false })
        ctx.fillStyle = '#172938'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
        const image = canvas.toDataURL('image/webp', .88)
        if (!image.startsWith('data:image/')) throw new Error('image')
        return image
    } finally { source.close() }
}

export const photoControls = () => {
    const box = h('section.photo-options', { hidden: true })
    const frame = h('div.photo-sample', { 'aria-hidden': 'true' })
    const choose = button('image', t('wall.choose'), async () => {
        choose.disabled = true
        try {
            const input = await pickImage()
            if (!input) return
            const image = await encode(input)
            if (!box.isConnected) return
            if (save({ ...defaults(), image })) { showPhoto(); sync() }
        } catch { toast(t('edit.noimage')) }
        finally { choose.disabled = false }
    }, { className: 'primary' })
    const remove = button('trash', t('wall.clear'), () => {
        if (save(defaults())) { showPhoto(); sync() }
    })
    const sliders = ['brightness', 'x', 'y'].map(key => {
        const input = h('input', { type: 'range', name: key, min: key === 'brightness' ? 35 : 0, max: key === 'brightness' ? 120 : 100 })
        const value = h('output')
        let previous
        input.oninput = () => {
            previous ??= photo[key]
            photo[key] = input.valueAsNumber
            value.textContent = photo[key] + '%'
            apply()
        }
        input.onchange = () => {
            if (!save(photo)) { photo[key] = previous ?? photo[key]; apply(); sync() }
            previous = undefined
        }
        return h('label', {}, h('span', {}, t('wall.' + key)), input, value)
    })
    function sync() {
        remove.hidden = !photo.image
        for (const label of sliders) {
            const input = label.querySelector('input')
            input.value = photo[input.name]
            label.querySelector('output').textContent = input.value + '%'
            label.hidden = !photo.image
        }
    }
    box.append(frame, h('div.photo-edit', {}, h('div.photo-actions', {}, choose, remove), ...sliders, h('small', {}, t('wall.local'))))
    loadPhoto().then(sync)
    return box
}
