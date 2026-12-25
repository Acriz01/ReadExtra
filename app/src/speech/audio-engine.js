// Voices from plugins: they return sound for a sentence, this plays it.
import { QueueEngine } from './queue-engine.js'

export class AudioEngine extends QueueEngine {
    #audio = new Audio()
    #ready = new Map()
    #stopped = null
    constructor(synthesise) {
        super()
        this.synthesise = synthesise
    }
    #fetch(text) {
        const key = this.voice + '\n' + text
        if (!this.#ready.has(key)) {
            const job = this.synthesise(this.voice, text).then(blob => URL.createObjectURL(blob))
            job.catch(() => this.#ready.delete(key))
            this.#ready.set(key, job)
            while (this.#ready.size > 8) {
                const [old, url] = this.#ready.entries().next().value
                this.#ready.delete(old)
                url.then(URL.revokeObjectURL, () => {})
            }
        }
        return this.#ready.get(key)
    }
    async say([text]) {
        let stopped = false
        const halt = new Promise(resolve => { this.#stopped = () => { stopped = true; resolve() } })
        const url = await Promise.race([this.#fetch(text), halt])
        if (stopped) return
        // have the next sentence ready, so there is no gap
        const next = this.peek()
        if (next) this.#fetch(next).catch(() => {})
        const audio = this.#audio
        audio.src = url
        audio.playbackRate = audio.defaultPlaybackRate = this.rate
        const ended = new Promise((resolve, reject) => {
            audio.onended = resolve
            audio.onerror = () => reject(new Error('audio'))
        })
        await audio.play()
        await Promise.race([ended, halt])
    }
    silence() { this.#stopped?.(); this.#audio.pause() }
}
