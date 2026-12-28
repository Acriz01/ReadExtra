// The Android shell exposes RxAndroid (see android/…/Bridge.java) and calls
// back through window.rxEvent(name, payload).
import { AndroidEngine } from '../speech/android-engine.js'

const rx = globalThis.RxAndroid
const handlers = {}
const on = name => callback => { (handlers[name] ??= []).push(callback) }
const pending = new Map()
let serial = 0

if (rx) {
    globalThis.rxEvent = (name, payload) => {
        if (name === 'reply') {
            const { id, error, ...rest } = payload
            const job = pending.get(id)
            pending.delete(id)
            if (error) job?.reject(new Error(error))
            else job?.resolve(rest)
            return
        }
        for (const callback of handlers[name] ?? []) callback(payload)
    }
    // the shell asks before leaving the app; "true" means the page dealt with it
    globalThis.rxBack = () => (handlers.back ?? []).some(callback => callback())
}

const call = (method, payload) => new Promise((resolve, reject) => {
    const id = ++serial
    pending.set(id, { resolve, reject })
    rx.call(id, method, JSON.stringify(payload))
})
const toBase64 = bytes => {
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
}

export const android = rx && {
    kind: 'android',
    os: 'android',
    save: (name, value) => rx.save(name, JSON.stringify(value)),
    remove: name => rx.remove(name),
    saveLog: async text => (await call('save-log', { text })).path,
    saveCover: async (id, base64) => rx.saveCover(id, base64),
    deleteCovers: async ids => rx.deleteCovers(JSON.stringify(ids)),
    listFolders: async path => (await fetch('/~folders?' + new URLSearchParams({ p: path ?? '' }))).json(),
    pickBook: async () => { const file = await call('pick-book', {}); return file.p ? file : null },
    pickPlugin: async () => {
        const { name, blob } = await call('pick-plugin', {})
        if (!name) return null
        return { name, data: new Uint8Array(await (await fetch('/~blob?id=' + blob)).arrayBuffer()) }
    },
    watch: () => {},
    openExternal: url => rx.openExternal(url),
    fullscreen: value => rx.setImmersive(value),
    keepAwake: () => {},
    keepScreenOn: value => rx.keepAwake(value),
    setMarkLabel: label => rx.setMarkLabel(label),
    setDark: () => {},
    setBars: dark => rx.setBars(dark),
    ready: () => rx.ready(),
    hasAccess: () => rx.hasAccess(),
    requestAccess: () => rx.requestAccess(),
    setOrientation: mode => rx.setOrientation(mode),
    onBack: on('back'),
    onInsets: on('insets'),
    onFoldersChanged: on('folders-changed'),
    onResume: on('resume'),
    // no window to hold: going to the back is noticed by the page itself
    holdClose: () => {},
    onLeave: () => {},
    onOpenFile: on('open-file'),
    onFullscreen: () => {},
    onHighlight: on('highlight'),
    allowUpdate: () => call('update-permission', {}),
    installUpdate: ({ version, size, sha256 }) => call('update-install', { version, size, sha256 }),
    cancelUpdate: () => call('update-cancel', {}),
    onUpdateProgress: on('update-progress'),
    request: async ({ url, method, headers, body }) => {
        const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
        const { blob, ...reply } = await call('request', { url, method, headers, body: bytes ? toBase64(new Uint8Array(bytes)) : null })
        const data = new Uint8Array(await (await fetch('/~blob?id=' + blob)).arrayBuffer())
        return { ...reply, data }
    },
    download: async options => (await call('download', options)).path,
    deleteFiles: paths => call('delete-files', { paths }),
    fetchTo: async options => (await call('fetch-to', options)).size,
    writeData: async (name, bytes) => {
        // the bridge only takes text, so big files go over in pieces
        for (let at = 0; at === 0 || at < bytes.length; at += 768000)
            if (!rx.writeData(name, toBase64(bytes.subarray(at, at + 768000)), at === 0)) throw new Error('storage')
    },
    onFetchProgress: on('fetch-progress'),
    signIn: async options => { const { error_text: error, ...rest } = await call('sign-in', options); return { ...rest, error } },
    cancelSignIn: () => call('cancel-sign-in', {}),
    pickImage: async () => {
        const { name, blob } = await call('pick-image', {})
        return name ? new Blob([await (await fetch('/~blob?id=' + blob)).arrayBuffer()]) : null
    },
    setTranslateLabel: label => rx.setTranslateLabel(label),
    onTranslate: on('translate'),
    createSpeech: () => new AndroidEngine(rx, on('speech')),
    holdSpeech: detail => rx.speech('hold', JSON.stringify(detail)),
    releaseSpeech: () => rx.speech('release', '{}'),
    onSpeechCommand: on('speech-command'),
}
