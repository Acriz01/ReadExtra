// Speaks a queue of sentences one after another. Subclasses only have to say
// some text; keeping the place, pausing and refilling is done here.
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
    /** How many letters are said in one go; 0 means one sentence at a time. */
    most = 0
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
    // sentences of one chapter that are said together, and whether more could still join them
    #group(from) {
        const first = this.#items[from], list = []
        let length = 0
        for (let i = from; ; i++) {
            const item = this.#items[i]
            if (!item) return { list, open: !this.#finished }
            if (list.length && (item.s !== first.s || length + item.t.length > this.most)) return { list, open: false }
            list.push(item)
            length += item.t.length
        }
    }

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
            const base = this.#at, { list } = this.#group(base)
            const next = list.length && this.#items[base + list.length] ? this.#group(base + list.length) : null
            try {
                await this.say(list.map(({ t }) => t), {
                    // the voice has come to sentence k of these
                    reached: k => {
                        const now = list[k]
                        if (run !== this.#run || !now || base + k <= this.#at) return
                        this.#at = base + k
                        this.emit('position', { s: now.s, i: now.i })
                    },
                    // what comes after them, once that is certain
                    next: next && !next.open ? next.list.map(({ t }) => t) : null,
                })
            }
            catch (error) {
                if (run !== this.#run) return
                this.pause()
                this.emit('error', { message: String(error?.message ?? error) })
                return
            }
            if (run !== this.#run) return
            this.#at = base + list.length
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
