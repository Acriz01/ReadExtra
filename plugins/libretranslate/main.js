// A LibreTranslate server, for example one started with: pip install libretranslate; libretranslate
readextra.translators.register({
    id: 'libre',
    name: 'LibreTranslate',
    async translate({ texts, from, to }) {
        const { url, key } = readextra.settings
        const response = await readextra.fetch(url.replace(/\/*$/, '') + '/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ q: texts, source: from, target: to, format: 'text', ...(key && { api_key: key }) }),
        })
        const answer = response.json()
        if (!response.ok) throw new Error(answer.error ?? 'HTTP ' + response.status)
        return answer.translatedText
    },
})
