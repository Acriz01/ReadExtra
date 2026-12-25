// Comics and picture books that do not say that they are: every chapter is one
// picture. They are shown like comics, page by page or as one strip.
const pictureOf = doc => {
    const images = doc?.querySelectorAll?.('img, image') ?? []
    return images.length === 1 && (doc.body ?? doc.documentElement).textContent.trim().length <= 12 ? images[0] : null
}

export const isPictureBook = async book => {
    const list = book.sections?.filter(section => section.linear !== 'no' && section.createDocument) ?? []
    if (list.length < 6) return false
    // ten pages from all over the book; the cover says nothing
    const step = Math.max(1, (list.length - 1) / 10)
    let seen = 0, pictures = 0
    for (let at = 1; at < list.length; at += step) {
        seen++
        let doc = null
        try { doc = await list[Math.floor(at)].createDocument() } catch { /* a broken chapter says nothing either */ }
        if (pictureOf(doc)) pictures++
        if (seen - pictures > 2) return false
    }
    return pictures >= seen * .8
}

/** A comic that says what it is, and whose page is one whole picture, not a piece of a larger one. */
export const isPlainPage = (doc, { width, height }) => {
    const picture = pictureOf(doc)
    if (!picture?.naturalWidth || picture.closest('svg')) return false
    const page = width / height, own = picture.naturalWidth / picture.naturalHeight
    if (!page || own / page < 1.6) return true
    // twice as wide as the page: both halves on one page, or this half only?
    const wide = doc.defaultView.getComputedStyle(picture).width
    return parseFloat(wide) <= (wide.endsWith('%') ? 100 : width * 1.05)
}

/** Turns a chapter of such a book into a page of its own size: the picture and nothing around it. */
export const makePage = doc => {
    const picture = pictureOf(doc)
    const style = doc.createElement('style')
    let width = 0, height = 0
    if (picture) {
        const svg = picture.closest('svg')
        if (svg) {
            const [, , w, h] = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number) ?? []
            width = w || parseFloat(picture.getAttribute('width')) || 1000
            height = h || parseFloat(picture.getAttribute('height')) || 1430
        } else ({ naturalWidth: width, naturalHeight: height } = picture)
        width ||= 1000
        height ||= 1430
        style.textContent = `html, body { margin: 0 !important; padding: 0 !important; width: auto !important; height: auto !important; max-width: none !important; position: static !important; transform: none !important; }
            /* files put the picture in the middle in many ways: moved half to the right, then pulled back */
            body > * { display: block !important; position: static !important; float: none !important; transform: none !important; translate: none !important; zoom: 1 !important; padding: 0 !important; border: 0 !important; object-fit: fill !important; width: ${width}px !important; height: ${height}px !important; max-width: none !important; max-height: none !important; margin: 0 !important; }`
        doc.body.replaceChildren(svg ?? picture)
    } else {
        // the few pages with words
        width = 900
        style.textContent = `html { font-size: 26px !important; line-height: 1.7; background: #fff; color: #1d2227; } body { margin: 0 !important; padding: 64px !important; box-sizing: border-box; width: ${width}px !important; } img, svg { max-width: 100%; height: auto; }`
        const { style: frame } = doc.defaultView.frameElement
        Object.assign(frame, { display: 'block', width: width + 'px', height: '1280px' })
    }
    doc.head?.append(style)
    height ||= Math.max(1280, doc.documentElement.scrollHeight)
    doc.querySelector('meta[name="viewport"]')?.remove()
    const meta = doc.createElement('meta')
    meta.setAttribute('name', 'viewport')
    meta.setAttribute('content', `width=${width}, height=${height}`)
    doc.head?.append(meta)
}
