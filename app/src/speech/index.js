// Connects an open book with a voice: feeds text ahead of time, follows along
// on the page and remembers the place.
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { plugins } from '../plugins/host.js'
import { language as uiLanguage, t } from '../i18n/index.js'
import { AudioEngine } from './audio-engine.js'

export const speaks = (lang, language) => lang.slice(0, 2).toLowerCase() === language.slice(0, 2).toLowerCase() || /^zh/i.test(language) && /^(cmn|yue)/i.test(lang)

const AHEAD = 260 // sentences: roughly twenty minutes, in case the page is put to sleep

export class Speech extends EventTarget {
    #system
    #engine
    #loading = false
    #next = 0
    #sleep = null
    active = false
    position = null
    constructor(viewer, book) {
        super()
        this.viewer = viewer
        this.book = book
        document.addEventListener('visibilitychange', this.#visible)
        platform.onSpeechCommand?.(({ action }) => {
            if (!this.active || !(this.#engine instanceof AudioEngine)) return
            ({ toggle: () => this.toggle(), next: () => this.skip(1), previous: () => this.skip(-1), stop: () => this.stop() })[action]?.()
        })
    }
    #emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })) }
    get playing() { return !!this.#engine?.playing }

    async voices() {
        this.#system ??= platform.createSpeech()
        const [own, extra] = [await this.#system.voices(), plugins.voices()]
        return [...extra, ...own]
    }
    #use(voice) {
        const plugin = plugins.voices().find(v => v.id === voice)
        const engine = plugin ? new AudioEngine((id, text) => plugins.speak(id, text)) : this.#system ??= platform.createSpeech()
        if (engine === this.#engine) return engine
        this.#engine?.stop()
        this.#engine = engine
        if (!engine.connected) {
            engine.connected = true
            engine.addEventListener('position', ({ detail }) => this.#moved(detail))
            engine.addEventListener('state', ({ detail }) => { this.#hold(detail.playing); platform.keepAwake(detail.playing); this.#emit('state', detail) })
            engine.addEventListener('need', () => this.#feed())
            engine.addEventListener('end', () => { this.stop(); this.#emit('end') })
            engine.addEventListener('stopped', () => this.stop())
            engine.addEventListener('error', ({ detail }) => this.#emit('error', detail))
        }
        return engine
    }
    // Android stops apps that play sound without telling the system
    #hold(playing) {
        if (!(this.#engine instanceof AudioEngine) || !platform.holdSpeech) return
        platform.holdSpeech({ title: this.book.t, author: this.book.a, playing, texts: this.#texts() })
    }
    #texts() {
        return { channel: t('speech'), pause: t('speech.pause'), play: t('speech.play'), previous: t('speech.previous'), next: t('speech.next'), stop: t('speech.stop') }
    }
    async start(from) {
        await this.viewer.prepareSpeech?.()
        const at = from ?? this.viewer.speechStart()
        const { rate } = store.settings.speech
        const voice = await this.#pickVoice()
        const items = []
        this.#next = at.s
        await this.#collect(items, this.viewer.speechAhead ?? AHEAD)
        if (!items.length) throw Object.assign(new Error('no text'), { code: 'no-text' })
        this.active = true
        const first = items.find(item => item.s === at.s && item.i >= at.i) ?? items[0]
        this.position = { s: first.s, i: first.i }
        this.#use(voice).start({
            items, at: this.position, rate, voice, title: this.book.t, author: this.book.a,
            texts: this.#texts(),
        })
        if (this.#next >= this.viewer.speechSections) this.#engine.finish()
        this.#emit('state', { playing: true })
    }
    get language() { return (this.viewer.speechLanguage ?? this.viewer.language ?? 'zh').toLowerCase() }
    /** The chosen voice, or one that fits the language of the book. */
    async #pickVoice() {
        const voices = await this.voices()
        const language = this.language
        const zh = language.startsWith('zh')
        // a voice chosen for one language does not read another
        const { voice, voices: chosen = {} } = store.settings.speech
        for (const id of [chosen[language.slice(0, 2)], voice]) {
            const found = voices.find(v => v.id === id)
            if (found && (found.plugin || speaks(found.lang, language))) return id
        }
        // an accent people here are used to, then any Chinese voice
        const order = zh ? [uiLanguage() === 'zh-Hans' ? /zh[-_]?(hans[-_])?cn/i : /zh[-_]?(hant[-_])?tw/i, /zh|cmn/i] : [new RegExp('^' + language.slice(0, 2), 'i')]
        for (const pattern of order) {
            const found = voices.find(v => pattern.test(v.lang))
            if (found) return found.id
        }
        return ''
    }
    async #collect(items, enough) {
        while (items.length < enough && this.#next < this.viewer.speechSections)
            items.push(...await this.viewer.speechItems(this.#next++))
    }
    async #feed() {
        if (this.#loading) return
        this.#loading = true
        try {
            const items = []
            await this.#collect(items, this.viewer.speechAhead ?? AHEAD)
            if (items.length) this.#engine.append(items)
            if (this.#next >= this.viewer.speechSections) this.#engine.finish()
        } finally { this.#loading = false }
    }
    #count = 0
    #moved(position) {
        this.position = position
        if (document.hidden) {
            // the page is asleep: note the place now, turn the pages later
            store.setState(this.book.id, { speech: position, last: Date.now() })
            if (this.#count++ % 5 === 0) store.flush()
        } else this.viewer.showSpeech(position)
    }
    #visible = () => {
        if (document.hidden || !this.active || !this.position) return
        this.viewer.showSpeech(this.position)
        store.setState(this.book.id, { speech: undefined })
    }
    toggle() { this.playing ? this.#engine.pause() : this.#engine.resume() }
    skip(by) { this.#engine.skip(by) }
    setRate(rate) { store.set({ speech: { ...store.settings.speech, rate } }); this.#engine?.setRate(rate) }
    async setVoice(voice) {
        const { speech } = store.settings
        store.set({ speech: { ...speech, voice, voices: { ...speech.voices, [this.language.slice(0, 2)]: voice } } })
        if (!this.active) return
        const isPlugin = id => plugins.voices().some(v => v.id === id)
        if (isPlugin(voice) || this.#engine instanceof AudioEngine) await this.start(this.position)
        else this.#engine.setVoice(voice)
    }
    /** Stop after some minutes; 0 turns the timer off. */
    setSleep(minutes) {
        clearTimeout(this.#sleep?.timer)
        this.#sleep = minutes ? { minutes, timer: setTimeout(() => { this.#sleep = null; if (this.playing) this.toggle(); this.#emit('sleep') }, minutes * 60000) } : null
    }
    get sleep() { return this.#sleep?.minutes ?? 0 }
    stop() {
        this.active = false
        this.setSleep(0)
        this.#engine?.stop()
        if (this.#engine instanceof AudioEngine) platform.releaseSpeech?.()
        platform.keepAwake(false)
        this.viewer.clearSpeech()
        this.#emit('stop')
    }
    destroy() {
        document.removeEventListener('visibilitychange', this.#visible)
        if (this.active) this.stop()
    }
}
