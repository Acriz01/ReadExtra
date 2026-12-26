// Small, display-only prints. The original cover stays under the print for
// focus and hover. A virtualized card owns its canvas, so no book cache grows.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const inks = {
    classicmac: [[10, 10, 10], [255, 255, 252]],
    pcb: [[6, 36, 31], [15, 79, 63], [47, 131, 99], [167, 212, 153], [251, 239, 181]],
    cyber: [[5, 13, 25], [39, 16, 33], [110, 25, 43], [196, 43, 56], [255, 84, 73], [255, 190, 164], [236, 246, 242]],
}

export function printCover(image) {
    const style = document.documentElement.dataset.style
    const palette = inks[style]
    if (!palette || !image.isConnected || !image.closest('.library')) return
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.className = 'cover-print'
    canvas.width = Math.min(184, image.clientWidth || 128)
    canvas.height = Math.round(canvas.width * 1.42)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const { width, height } = canvas
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
    let pixels
    try { pixels = ctx.getImageData(0, 0, width, height) }
    catch { return } // A WebView may not grant pixel access to a local cover.
    const { data } = pixels
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
        const luma = (.299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]) / 255
        const threshold = (bayer[(y & 3) * 4 + (x & 3)] + .5) / 16
        const tone = luma * (palette.length - 1)
        const level = style === 'cyber' ? Math.round(tone) : Math.floor(tone + threshold)
        const ink = palette[level]
        data[i] = ink[0]; data[i + 1] = ink[1]; data[i + 2] = ink[2]
    }
    ctx.putImageData(pixels, 0, 0)
    image.after(canvas)
}
