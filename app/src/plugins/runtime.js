// Runs inside the plugin's own worker, ahead of the plugin's code. The worker
// has no access to the page, the files or the network; everything goes through
// the calls below, and the app checks each of them.
export const runtime = `
const readextra = (() => {
    const waiting = new Map(), handlers = new Map()
    let serial = 0
    const post = self.postMessage.bind(self)
    const call = (name, ...args) => new Promise((resolve, reject) => {
        const id = ++serial
        waiting.set(id, { resolve, reject })
        post({ id, call: name, args })
    })
    self.addEventListener('message', async ({ data }) => {
        if (data.reply) {
            const job = waiting.get(data.reply)
            waiting.delete(data.reply)
            data.error ? job.reject(new Error(data.error)) : job.resolve(data.value)
            return
        }
        if (data.settings) { Object.assign(api.settings, data.settings); return }
        try { post({ answer: data.ask, value: await handlers.get(data.handler)(...data.args) }) }
        catch (error) { post({ answer: data.ask, error: String(error && error.message || error) }) }
    })
    const register = (kind, methods) => item => {
        const info = { ...item }
        for (const name of methods) if (typeof item[name] === 'function') {
            const handler = kind + ':' + item.id + ':' + name
            handlers.set(handler, item[name].bind(item))
            info[name] = handler
        }
        for (const [key, value] of Object.entries(info)) if (typeof value === 'function') delete info[key]
        return call('register', kind, info)
    }
    const api = {
        settings: {},
        fetch: async (url, options) => {
            const { status, headers, data } = await call('fetch', String(url), options)
            return {
                status, headers, ok: status >= 200 && status < 300,
                bytes: () => data, text: () => new TextDecoder().decode(data), json: () => JSON.parse(new TextDecoder().decode(data)),
            }
        },
        parseXML: text => call('parseXML', text),
        toast: text => call('toast', String(text)),
        voices: { register: register('voice', ['speak']) },
        sources: { register: register('source', ['list', 'search']) },
        translators: { register: register('translator', ['translate']) },
        commands: { register: register('command', ['run']) },
        library: {
            list: () => call('library.list'),
            update: (id, changes) => call('library.update', id, changes),
            addToShelf: (ids, shelf) => call('library.addToShelf', ids, shelf),
        },
    }
    return Object.freeze(api)
})();
`
