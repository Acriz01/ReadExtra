// Pretends to be the Android shell, so the phone layout can be checked in the desktop app.
(() => {
    const rx = globalThis.rxDesktop, log = globalThis.rxLog = []
    if (!rx || globalThis.RxAndroid) return
    let queue = [], at = 0, timer
    const tell = (name, payload) => setTimeout(() => globalThis.rxEvent(name, payload))
    const speak = () => {
        clearTimeout(timer)
        const item = queue[at]
        if (!item) return
        tell('speech', { type: 'position', s: item.s, i: item.i })
        if (queue.length - at < 40) tell('speech', { type: 'need' })
        timer = setTimeout(() => { at++; speak() }, globalThis.rxPace ?? 400)
    }
    globalThis.RxAndroid = {
        save: (n, v) => rx.save(n, v), remove: n => rx.remove(n), saveCover: (id, d) => { rx.saveCover(id, d) }, deleteCovers: ids => { rx.deleteCovers(JSON.parse(ids)) },
        openExternal: url => log.push(['open', url]), setImmersive: v => log.push(['immersive', v]), keepAwake: v => log.push(['awake', v]),
        setMarkLabel: v => log.push(['mark', v]), setTranslateLabel: v => log.push(['translate', v]), writeData: () => true, setBars: v => log.push(['bars', v]), ready: () => {}, hasAccess: () => globalThis.rxAccess ?? true, requestAccess: () => { globalThis.rxAccess = true; tell('resume', {}) },
        setOrientation: v => log.push(['orientation', v]), call: async (id, method, json) => {
            // the network goes through the desktop shell here
            const p = JSON.parse(json)
            try {
                if (method === 'fetch-to') return tell('reply', { id, size: await rx.fetchTo(p) })
                if (method === 'save-log') { log.push(['log', p.text]); return tell('reply', { id, path: '/storage/emulated/0/Download/ReadExtra-log.txt' }) }
                if (method === 'delete-files') return tell('reply', { id, ...await rx.deleteFiles(p.paths, true) })
                if (method === 'request') { const { data, ...rest } = await rx.request({ ...p, body: p.body ? Uint8Array.from(atob(p.body), c => c.charCodeAt(0)) : undefined }); (globalThis.rxBlobs ??= {})[id] = data; return tell('reply', { id, ...rest, blob: id }) }
            } catch (e) { return tell('reply', { id, error: e.message }) }
            tell('reply', { id, error: 'not here' })
        },
        speech: (command, json) => {
            const p = JSON.parse(json)
            log.push(['speech', command])
            if (command === 'voices') tell('speech', { type: 'voices', voices: [{ id: 'v-tw', name: '國語', lang: 'zh-TW' }, { id: 'v-en', name: 'English', lang: 'en-US' }] })
            if (command === 'start') { queue = p.items; at = queue.findIndex(x => x.s === p.at.s && x.i === p.at.i); globalThis.rxVoice = p.voice; tell('speech', { type: 'state', playing: true }); speak() }
            if (command === 'append') queue.push(...p.items)
            if (command === 'pause') { clearTimeout(timer); tell('speech', { type: 'state', playing: false }) }
            if (command === 'resume') { tell('speech', { type: 'state', playing: true }); speak() }
            if (command === 'skip') { at += p.by; speak() }
            if (command === 'stop') clearTimeout(timer)
        },
    }
    const real = globalThis.fetch
    globalThis.fetch = (url, ...rest) => String(url).startsWith('/~blob') ? Promise.resolve(new Response(globalThis.rxBlobs[new URLSearchParams(String(url).split('?')[1]).get('id')])) : String(url).startsWith('/~folders') ? (() => {
        const p = new URLSearchParams(String(url).split('?')[1]).get('p')
        const tree = { '': ['/storage/emulated/0'], '/storage/emulated/0': ['Books', 'Documents', 'Download', 'Pictures'].map(n => '/storage/emulated/0/' + n) }
        return Promise.resolve(new Response(JSON.stringify({ path: p || null, parent: p ? '' : null, books: p.endsWith('Books') ? 128 : 0, folders: (tree[p] ?? []).map(path => ({ path, kind: p ? '' : 'phone' })), kind: p === '/storage/emulated/0' ? 'phone' : '' })))
    })() : real(url, ...rest)
})()
