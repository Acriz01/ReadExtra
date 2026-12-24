// Translation by a language model behind an OpenAI-style address.
const NAMES = {
    'zh-Hant': 'Traditional Chinese (繁體中文)', 'zh-Hans': 'Simplified Chinese (简体中文)', en: 'English', ja: 'Japanese', ko: 'Korean',
    de: 'German', fr: 'French', es: 'Spanish',
}
const nameOf = code => {
    try { return NAMES[code] ?? new Intl.DisplayNames(['en'], { type: 'language' }).of(code) } catch { return code }
}

const ask = async (system, user) => {
    const { url, key, model } = readextra.settings
    const response = await readextra.fetch(url.replace(/\/*$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0.2, stream: false }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.text().slice(0, 160)}`)
    // models that think aloud put their thoughts in front
    return (response.json().choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
}

readextra.translators.register({
    id: 'ai',
    name: 'AI 翻譯',
    async translate({ texts, from, to }) {
        const system = `You are a professional book translator. Translate from ${nameOf(from)} into ${nameOf(to)}. Keep the meaning, tone and names consistent. Do not explain, summarise or leave anything out. ${readextra.settings.note || ''}`
        if (texts.length > 1) {
            const answer = await ask(system + ' The text has numbered parts such as [[1]]. Answer with the same numbers in the same order, each followed by its translation.',
                texts.map((text, i) => `[[${i + 1}]]\n${text}`).join('\n\n'))
            const parts = {}
            for (const [, n, text] of answer.matchAll(/\[\[(\d+)\]\]\s*([\s\S]*?)(?=\[\[\d+\]\]|$)/g)) parts[n] = text.trim()
            if (texts.every((_, i) => parts[i + 1])) return texts.map((_, i) => parts[i + 1])
        }
        // one at a time when the numbers got lost
        const out = []
        for (const text of texts) out.push(await ask(system + ' Answer with the translation only.', text))
        return out
    },
})
