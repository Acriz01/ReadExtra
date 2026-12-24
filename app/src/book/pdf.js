// PDF.js, loaded only when a PDF is opened or its cover is needed.
let ready
const loadPdfJs = () => ready ??= (async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const code = await (await fetch('/pdfjs/pdf.worker.mjs')).blob()
    // started from a blob: some Android versions do not hand worker requests to the app
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    return { pdfjs, url }
})()

export const openPdf = async (file, onPassword) => {
    const { pdfjs, url } = await loadPdfJs()
    const base = new URL('/pdfjs/', location.href).href
    // a worker per document, so closing one never disturbs another
    const port = new Worker(url, { type: 'module' })
    const worker = new pdfjs.PDFWorker({ port })
    const options = {
        worker, cMapUrl: base + 'cmaps/', standardFontDataUrl: base + 'standard_fonts/',
        wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/',
        useWorkerFetch: false, isEvalSupported: false, enableXfa: false,
    }
    if (file instanceof File) options.data = new Uint8Array(await file.arrayBuffer())
    else {
        const transport = new pdfjs.PDFDataRangeTransport(file.size, [])
        transport.requestDataRange = (begin, end) => {
            file.slice(begin, end).arrayBuffer().then(chunk => transport.onDataRange(begin, new Uint8Array(chunk)))
        }
        options.range = transport
        options.disableAutoFetch = true
        options.disableStream = true
    }
    const task = pdfjs.getDocument(options)
    const close = async () => {
        await task.destroy().catch(() => {})
        worker.destroy()
        port.terminate()
    }
    let refused = false
    if (onPassword) task.onPassword = async (update, reason) => {
        const password = await onPassword(reason === 2)
        if (password == null) { refused = true; close() }
        else update(password)
    }
    try { return { pdfjs, doc: await task.promise, close } }
    catch (error) {
        close()
        throw refused || error?.name === 'PasswordException'
            ? Object.assign(new Error('password'), { code: 'password' }) : error
    }
}
