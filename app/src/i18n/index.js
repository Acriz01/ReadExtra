// Interface texts. Eight languages are built in; plugins can add more by
// supplying a JSON file with the same keys (missing keys fall back to English).
import hant from './zh-Hant.json'
import hans from './zh-Hans.json'
import en from './en.json'
import ja from './ja.json'
import ko from './ko.json'
import de from './de.json'
import fr from './fr.json'
import es from './es.json'

const languages = new Map([
    ['zh-Hant', { name: '繁體中文', texts: hant }],
    ['zh-Hans', { name: '简体中文', texts: hans }],
    ['en', { name: 'English', texts: en }],
    ['ja', { name: '日本語', texts: ja }],
    ['ko', { name: '한국어', texts: ko }],
    ['de', { name: 'Deutsch', texts: de }],
    ['fr', { name: 'Français', texts: fr }],
    ['es', { name: 'Español', texts: es }],
])
let current = 'zh-Hant'

export const addLanguage = (code, name, texts) => languages.set(code, { name, texts, plugin: true })
export const removeLanguage = code => { if (languages.get(code)?.plugin) languages.delete(code) }
export const listLanguages = () => [...languages].map(([code, { name }]) => ({ code, name }))

const systemLanguage = () => {
    for (const tag of navigator.languages ?? [navigator.language]) {
        // Singapore and Malaysia write Simplified, Hong Kong and Macau Traditional, unless the tag says otherwise
        if (/^zh/i.test(tag)) return /hans/i.test(tag) || !/hant/i.test(tag) && /-(cn|sg|my)$/i.test(tag) ? 'zh-Hans' : 'zh-Hant'
        if (languages.has(tag)) return tag
        const base = tag.split('-')[0]
        if (languages.has(base)) return base
    }
    return 'en'
}
export const setLanguage = choice => {
    current = choice && choice !== 'auto' && languages.has(choice) ? choice : systemLanguage()
    document.documentElement.lang = current
}
export const language = () => current

export const t = (key, values) => {
    const texts = languages.get(current)?.texts
    let text = values?.n === '1' && texts?.[key + '.one'] || (texts?.[key] ?? en[key] ?? key)
    if (values) for (const [name, value] of Object.entries(values)) text = text.replaceAll(`{${name}}`, value)
    return text
}
