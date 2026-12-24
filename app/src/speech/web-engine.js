// The voices that come with Windows and macOS.
import { QueueEngine } from './queue-engine.js'

const loadVoices = () => new Promise(resolve => {
    const now = speechSynthesis.getVoices()
    if (now.length) return resolve(now)
    speechSynthesis.addEventListener('voiceschanged', () => resolve(speechSynthesis.getVoices()), { once: true })
    setTimeout(() => resolve(speechSynthesis.getVoices()), 1500)
})

export class WebSpeechEngine extends QueueEngine {
    async voices() {
        return (await loadVoices()).map(({ voiceURI, name, lang }) => ({ id: voiceURI, name, lang }))
    }
    async say(text) {
        const voices = await loadVoices()
        if (!voices.length) throw Object.assign(new Error('no voices'), { code: 'no-voices' })
        return new Promise((resolve, reject) => {
            const utterance = new SpeechSynthesisUtterance(text)
            const voice = voices.find(v => v.voiceURI === this.voice)
            if (voice) { utterance.voice = voice; utterance.lang = voice.lang }
            utterance.rate = this.rate
            utterance.onend = resolve
            utterance.onerror = e => ['canceled', 'interrupted'].includes(e.error) ? resolve() : reject(new Error(e.error))
            // Chromium forgets utterances that nothing refers to
            this.current = utterance
            speechSynthesis.speak(utterance)
        })
    }
    silence() { speechSynthesis.cancel() }
}
