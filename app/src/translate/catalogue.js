// Reads the public list of translation packs that Firefox uses.
// https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records
const PARTS = ['model', 'lex', 'vocab', 'srcvocab', 'trgvocab']
const number = version => version.split('.').reduce((sum, n) => sum * 1000 + parseInt(n), 0)

/** One entry per direction: { from, to, version, size, files: [{ type, location, size, hash, zst }] } */
export const readCatalogue = records => {
    const groups = new Map()
    for (const record of records) {
        const { sourceLanguage: from, targetLanguage: to, architecture = '', version = '0', fileType: type, attachment, filter_expression: filter = '' } = record
        // test versions and models too heavy for phones stay out
        if (!from || !to || !attachment || !PARTS.includes(type) || !/^\d+(\.\d+)*$/.test(version) || parseInt(version) > 3) continue
        if (/channel/.test(filter)) continue
        const key = [from, to, architecture, version].join('|')
        if (!groups.has(key)) groups.set(key, { from, to, version, heavy: /!=\s*'Android'/.test(filter), files: [] })
        const group = groups.get(key)
        if (!group.files.some(file => file.type === type)) group.files.push({
            type, location: attachment.location, size: attachment.size, hash: attachment.hash, zst: /zst/.test(attachment.mimetype + attachment.location),
        })
    }
    const best = new Map()
    for (const group of groups.values()) {
        const has = type => group.files.some(file => file.type === type)
        if (!has('model') || !(has('vocab') || has('srcvocab') && has('trgvocab'))) continue
        const key = group.from + '|' + group.to, old = best.get(key)
        if (!old || old.heavy && !group.heavy || old.heavy === group.heavy && number(group.version) > number(old.version)) best.set(key, group)
    }
    return [...best.values()].map(({ heavy, ...pack }) => ({ ...pack, size: pack.files.reduce((sum, file) => sum + file.size, 0) }))
}

/** The packs needed to get from one language to another: one, two (by way of English), or none that would do. */
export const findRoute = (packs, from, to) => {
    const pack = (a, b) => packs.find(p => p.from === a && p.to === b)
    const direct = pack(from, to)
    if (direct) return [direct]
    const first = pack(from, 'en'), second = pack('en', to)
    return from !== 'en' && to !== 'en' && first && second ? [first, second] : null
}
