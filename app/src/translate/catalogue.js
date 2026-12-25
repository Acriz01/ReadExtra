// Reads the two public lists of translation packs that Mozilla keeps:
// what Firefox uses, with the checksums, from
//   https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records
// and where the same files can be downloaded by everybody, from
//   https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json
// (the servers of Firefox itself answer 406 to programs built on Chromium)
const PARTS = { model: 'model', lex: 'lexicalShortlist', vocab: 'vocab', srcvocab: 'srcVocab', trgvocab: 'trgVocab' }
const number = version => version.split('.').reduce((sum, n) => sum * 1000 + parseInt(n), 0)

/** One entry per direction: { from, to, version, size, files: [{ type, path, size, hash }] }; `hash` is that of the unpacked file. */
export const readCatalogue = (records, registry) => {
    const groups = new Map()
    const known = new Map(Object.values(registry?.models ?? {}).flat().map(model => [model.files?.model?.uncompressedHash, model.files]))
    for (const record of records) {
        const { sourceLanguage: from, targetLanguage: to, architecture = '', version = '0', fileType: type, attachment, filter_expression: filter = '' } = record
        // test versions and models too heavy for phones stay out
        if (!from || !to || !attachment || !(type in PARTS) || !/^\d+(\.\d+)*$/.test(version) || parseInt(version) > 3) continue
        if (/channel/.test(filter)) continue
        const key = [from, to, architecture, version].join('|')
        if (!groups.has(key)) groups.set(key, { from, to, version, heavy: /!=\s*'Android'/.test(filter), files: [] })
        const group = groups.get(key)
        if (!group.files.some(file => file.type === type)) group.files.push({
            type, size: attachment.size, hash: record.decompressedHash,
        })
    }
    const best = new Map()
    for (const group of groups.values()) {
        const has = type => group.files.some(file => file.type === type)
        if (!has('model') || !(has('vocab') || has('srcvocab') && has('trgvocab'))) continue
        // the same model in the other list tells where to get it
        const places = known.get(group.files.find(file => file.type === 'model').hash)
        for (const file of group.files) file.path = places?.[PARTS[file.type]]?.path
        if (!group.files.every(file => file.path && file.hash)) continue
        const key = group.from + '|' + group.to, old = best.get(key)
        if (!old || old.heavy && !group.heavy || old.heavy === group.heavy && number(group.version) > number(old.version)) best.set(key, group)
    }
    return [...best.values()].map(({ heavy, ...pack }) => ({ ...pack, size: pack.files.reduce((sum, file) => sum + file.size, 0) }))
}

/** The packs needed to get from one language to another: one, two (by way of English), or none that would do. */
export const findRoute = (packs, from, to) => {
    // the two ways of writing Chinese share a pack; the text is converted before or after
    const other = code => ({ 'zh-Hant': 'zh-Hans', 'zh-Hans': 'zh-Hant' })[code]
    const pack = (a, b) => packs.find(p => p.from === a && p.to === b) ?? packs.find(p => p.from === (other(a) ?? a) && p.to === (other(b) ?? b))
    const direct = pack(from, to)
    if (direct) return [direct]
    const first = pack(from, 'en'), second = pack('en', to)
    return from !== 'en' && to !== 'en' && first && second ? [first, second] : null
}
