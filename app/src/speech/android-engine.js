// On Android a foreground service owns the queue, so reading goes on with the
// screen off, and the lock screen and headset buttons work.
export class AndroidEngine extends EventTarget {
    playing = false
    #voices
    constructor(rx, onEvent) {
        super()
        this.rx = rx
        onEvent(({ type, ...detail }) => {
            if (type === 'voices') return this.#voices?.(detail.voices)
            if (type === 'state') this.playing = detail.playing
            this.dispatchEvent(new CustomEvent(type, { detail }))
        })
    }
    voices() {
        return new Promise(resolve => {
            this.#voices = resolve
            this.rx.speech('voices', '{}')
            setTimeout(() => resolve([]), 8000)
        })
    }
    #send(command, payload = {}) { this.rx.speech(command, JSON.stringify(payload)) }
    start({ items, at, rate, voice, title, author, texts }) {
        this.playing = true
        this.#send('start', { items, at, rate, voice, title, author, texts })
    }
    append(items) { this.#send('append', { items }) }
    finish() { this.#send('finish') }
    pause() { this.#send('pause') }
    resume() { this.#send('resume') }
    skip(by) { this.#send('skip', { by }) }
    setRate(rate) { this.#send('rate', { rate }) }
    setVoice(voice) { this.#send('voice', { voice }) }
    stop() { this.playing = false; this.#send('stop') }
}
