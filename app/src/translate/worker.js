// Runs the translation engine of Firefox (Bergamot, MPL-2.0) in a worker of
// its own. The build puts the engine's loader, loadBergamot(), in front.
/* global loadBergamot */
import { decompress } from 'fzstd'

const ALIGNMENT = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 }
const CONFIG = {
    'beam-size': 1, normalize: '1.0', 'word-penalty': 0, 'max-length-break': 128, 'mini-batch-words': 512,
    workspace: 64, 'max-length-factor': '2.0', 'skip-cost': true, 'cpu-threads': 0, quiet: true,
    'quiet-translation': true, 'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft',
}
const config = Object.entries(CONFIG).map(([key, value]) => `            ${key}: ${value}\n`).join('')

let engine, service
const models = new Map()

const jobs = {
    async init({ wasm }) {
        engine = await new Promise((resolve, reject) => {
            const module = loadBergamot({
                INITIAL_MEMORY: 41943040, print() {}, printErr() {}, wasmBinary: wasm,
                onAbort: () => reject(new Error('engine')),
                onRuntimeInitialized: async () => { await null; resolve(module) },
            })
        })
        service = new engine.BlockingService({ cacheSize: 0 })
    },
    model({ key, from, to, files }) {
        if (models.has(key)) return
        const memory = {}
        for (const [type, { data, zst }] of Object.entries(files)) {
            const bytes = zst ? decompress(new Uint8Array(data)) : new Uint8Array(data)
            memory[type] = new engine.AlignedMemory(bytes.length, ALIGNMENT[type])
            memory[type].getByteArrayView().set(bytes)
        }
        const vocabulary = new engine.AlignedMemoryList()
        for (const type of memory.vocab ? ['vocab'] : ['srcvocab', 'trgvocab']) vocabulary.push_back(memory[type])
        models.set(key, new engine.TranslationModel(from, to, `\n${config}            `, memory.model, memory.lex ?? null, vocabulary, null))
    },
    translate({ route, texts }) {
        const messages = new engine.VectorString(), options = new engine.VectorResponseOptions()
        try {
            for (const text of texts) {
                messages.push_back(text)
                options.push_back({ qualityScores: false, alignment: false, html: false })
            }
            const [first, second] = route.map(key => models.get(key))
            const answers = second ? service.translateViaPivoting(first, second, messages, options) : service.translate(first, messages, options)
            const out = texts.map((_, i) => answers.get(i).getTranslatedText())
            answers.delete()
            return out
        } finally { messages.delete(); options.delete() }
    },
}
self.onmessage = async ({ data: { id, type, ...job } }) => {
    try { self.postMessage({ id, value: await jobs[type](job) }) }
    catch (error) { self.postMessage({ id, error: String(error?.message ?? error) }) }
}
