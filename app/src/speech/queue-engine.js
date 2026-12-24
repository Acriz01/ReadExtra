// Speaks a queue of sentences one after another. Subclasses only have to say
// one sentence; keeping the place, pausing and refilling is done here.
//
// Events: position { s, i }, state { playing }, need, end, error { message }
const LOW = 40

export class QueueEngine extends EventTarget {
    rate = 1
    voice = ''
    playing = false
    #items = []
    #at = 0
    #run = 0
    #finished = false
    #waiting = null
    emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })) }

    start({ items, at, rate, voice }) {
        this.silence()
        Object.assign(this, { rate, voice })
        this.#items = items
        this.#finished = false
        this.#at = Math.max(0, items.findIndex(item => item.s === at.s && item.i >= at.i))
        this.resume()
    }
    append(items) {
        this.#items.push(...items)
        this.#waiting?.()
        this.#waiting = null
    }
    finish() { this.#finished = true; this.#waiting?.(); this.#waiting = null }
    get remaining() { return this.#items.length - this.#at }
    peek(ahead = 1) { return this.#items[this.#at + ahead]?.t }

    async #loop() {
        const run = ++this.#run
        while (run === this.#run && this.playing) {
            if (this.remaining < LOW && !this.#finished) this.emit('need')
            const item = this.#items[this.#at]
            if (!item) {
                if (this.#finished) { this.playing = false; this.emit('state', { playing: false }); this.emit('end'); return }
                await new Promise(resolve => { this.#waiting = resolve })
                continue
            }
            this.emit('position', { s: item.s, i: item.i })
            try { await this.say(item.t) }
            catch (error) {
                if (run !== this.#run) return
                this.pause()
                this.emit('error', { message: String(error?.message ?? error) })
                return
            }
            if (run !== this.#run) return
            this.#at++
        }
    }
    resume() {
        this.playing = true
        this.emit('state', { playing: true })
        this.#loop()
    }
    pause() {
        this.playing = false
        this.#run++
        this.silence()
        this.emit('state', { playing: false })
    }
    skip(by) {
        this.#run++
        this.silence()
        this.#at = Math.max(0, Math.min(this.#items.length - 1, this.#at + by))
        if (this.playing) this.#loop()
        else { const item = this.#items[this.#at]; if (item) this.emit('position', { s: item.s, i: item.i }) }
    }
    setRate(rate) { this.rate = rate; this.#again() }
    setVoice(voice) { this.voice = voice; this.#again() }
    #again() { if (this.playing) { this.#run++; this.silence(); this.#loop() } }
    stop() { this.playing = false; this.#run++; this.silence(); this.#items = [] }
    async voices() { return [] }
    async say() {}
    silence() {}
}
