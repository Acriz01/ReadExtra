// One voice per name in the settings. Changing the names needs the plugin to
// be switched off and on again.
const names = readextra.settings.voices.split(/[,，、]/).map(name => name.trim()).filter(Boolean)

names.forEach((name, i) => readextra.voices.register({
    id: 'voice' + i,
    name,
    lang: 'zh-Hant',
    async speak({ text }) {
        const { url, key, model } = readextra.settings
        const response = await readextra.fetch(url.replace(/\/*$/, '') + '/audio/speech', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) },
            body: JSON.stringify({ model, voice: name, input: text, response_format: 'mp3' }),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.text().slice(0, 120)}`)
        return { data: response.bytes(), type: response.headers['content-type'] || 'audio/mpeg' }
    },
}))
