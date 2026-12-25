// What a colour chosen by hand means for the rest of the page.
export const isColour = text => /^#[0-9a-f]{6}$/i.test(text ?? '')
const parts = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
export const luminance = hex => {
    const [r, g, b] = parts(hex).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    return .2126 * r + .7152 * g + .0722 * b
}
/** 1 (the same) to 21 (black on white); text needs about 4.5. */
export const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (light + .05) / (dark + .05)
}
export const isDark = hex => luminance(hex) < .2
/** Letters that can be read on this background. */
export const inkOn = hex => contrast('#1d2227', hex) >= contrast('#dde2e7', hex) ? '#1d2227' : '#dde2e7'

const hex = values => '#' + values.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
/** Hue 0–360, saturation and brightness 0–1. */
export const fromHSV = ({ h, s, v }) => {
    const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) }
    return hex([f(5), f(3), f(1)])
}
export const toHSV = colour => {
    const [r, g, b] = parts(colour).map(v => v / 255), v = Math.max(r, g, b), d = v - Math.min(r, g, b)
    const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4
    return { h: h * 60, s: v ? d / v : 0, v }
}
