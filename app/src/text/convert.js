// Shows a book in Traditional or Simplified characters. The dictionaries are
// large, so they are only loaded once somebody asks for a conversion.
const loaders = {
    trad: async () => (await import('opencc-js/cn2t')).Converter({ from: 'cn', to: 'tw' }),
    simp: async () => (await import('opencc-js/t2cn')).Converter({ from: 'tw', to: 'cn' }),
}
const ready = {}

export const loadConverter = async mode => {
    if (!loaders[mode]) return null
    return ready[mode] ??= await loaders[mode]()
}

export const getConverter = mode => ready[mode] ?? null

export const convertDocument = (doc, convert) => {
    const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, 4 /* SHOW_TEXT */)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const name = node.parentNode?.localName
        if (name === 'script' || name === 'style') continue
        const text = node.nodeValue
        if (!/[\u3400-\u9fff\uf900-\ufaff]/.test(text)) continue
        const converted = convert(text)
        if (converted !== text) node.nodeValue = converted
    }
}
