// DeepL's own interface: https://developers.deepl.com/api-reference/translate
const TARGET = { 'zh-Hant': 'ZH-HANT', 'zh-Hans': 'ZH-HANS', en: 'EN-US', pt: 'PT-BR' }

readextra.translators.register({
    id: 'deepl',
    name: 'DeepL',
    async translate({ texts, from, to }) {
        const { key } = readextra.settings
        if (!key) throw new Error('請先在外掛設定填寫 API 金鑰')
        const response = await readextra.fetch(`https://${key.trim().endsWith(':fx') ? 'api-free' : 'api'}.deepl.com/v2/translate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'DeepL-Auth-Key ' + key.trim() },
            body: JSON.stringify({ text: texts, source_lang: from.split('-')[0].toUpperCase(), target_lang: TARGET[to] ?? to.toUpperCase() }),
        })
        if (response.status === 456) throw new Error('這個月的 DeepL 額度用完了')
        if (response.status === 403) throw new Error('DeepL 不接受這組金鑰')
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.text().slice(0, 160)}`)
        return response.json().translations.map(({ text }) => text)
    },
})
