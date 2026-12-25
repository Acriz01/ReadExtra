// The voices that come with Windows and macOS.
//
// Starting a voice takes these systems up to half a second. Said one by one,
// sentences come with a stumble in between, so several are said in one go, and
// the next ones are handed over before the voice has finished.
import { QueueEngine } from './queue-engine.js'

const loadVoices = () => new Promise(resolve => {
    const now = speechSynthesis.getVoices()
    if (now.length) return resolve(now)
    speechSynthesis.addEventListener('voiceschanged', () => resolve(speechSynthesis.getVoices()), { once: true })
    setTimeout(() => resolve(speechSynthesis.getVoices()), 1500)
})
// the better recordings some systems offer say so in their names
const GOOD = /natural|neural|premium|enhanced|優質|增強|优质|增强|高品質|拡張/i

/** One text out of several sentences: { text, starts } */
export const joinSentences = sentences => {
    let text = ''
    const starts = []
    for (const sentence of sentences) {
        const cjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(sentence)
        if (text && !(cjk && /[\u3000-\u303f\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]$/.test(text))) text += ' '
        starts.push(text.length)
        // a heading would run into the sentence after it
        text += sentence + (/[\p{L}\p{N}]$/u.test(sentence) ? cjk ? '。' : '.' : '')
    }
    return { text, starts }
}

export class WebSpeechEngine extends QueueEngine {
    most = 280
    #ahead = null
    // letters per second at normal speed, learned while speaking
    #pace = 0
    async voices() {
        const all = (await loadVoices()).map(({ voiceURI, name, lang }) => ({ id: voiceURI, name, lang }))
        return [...all.filter(({ name }) => GOOD.test(name)), ...all.filter(({ name }) => !GOOD.test(name))]
    }
    #speak(sentences, voices) {
        const { text, starts } = joinSentences(sentences)
        const job = { key: sentences.join('\n'), reached: () => {}, begun: 0 }
        const utterance = job.utterance = new SpeechSynthesisUtterance(text)
        const voice = voices.find(v => v.voiceURI === this.voice)
        if (voice) { utterance.voice = voice; utterance.lang = voice.lang }
        utterance.rate = this.rate
        const at = index => { let k = 0; while (k + 1 < starts.length && starts[k + 1] <= index) k++; return k }
        let told = false, timer
        utterance.onboundary = e => { told = true; job.reached(at(e.charIndex)) }
        utterance.onstart = () => {
            job.begun = performance.now()
            // some voices never say where they are: then the time tells, roughly
            timer = setInterval(() => {
                const seconds = (performance.now() - job.begun) / 1000
                if (!told && seconds > 1.5) job.reached(at(seconds * (this.#pace || (/[\u3040-\u30ff\u3400-\u9fff]/.test(text) ? 4.3 : 14)) * utterance.rate))
            }, 250)
        }
        job.done = new Promise((resolve, reject) => {
            utterance.onend = () => {
                clearInterval(timer)
                const seconds = (performance.now() - job.begun) / 1000
                if (job.begun && text.length > 60 && seconds > 3) this.#pace = text.length / seconds / utterance.rate
                resolve()
            }
            utterance.onerror = e => { clearInterval(timer); ['canceled', 'interrupted'].includes(e.error) ? resolve() : reject(new Error(e.error)) }
        })
        job.done.catch(() => {})
        speechSynthesis.speak(utterance)
        return job
    }
    async say(sentences, { reached = () => {}, next } = {}) {
        const voices = await loadVoices()
        if (!voices.length) throw Object.assign(new Error('no voices'), { code: 'no-voices' })
        const ready = this.#ahead?.key === sentences.join('\n') ? this.#ahead : null
        if (this.#ahead && !ready) this.silence()
        // Chromium forgets utterances that nothing refers to
        const job = this.current = ready ?? this.#speak(sentences, voices)
        this.#ahead = null
        job.reached = reached
        if (next) this.#ahead = this.#speak(next, voices)
        await job.done
    }
    silence() {
        this.#ahead = null
        speechSynthesis.cancel()
    }
}
