// Where the copy is kept. Both places offer the same four calls:
// list() -> [{ name, time }], read(name) -> bytes, write(name, bytes), remove(name)
import { platform } from '../platform/index.js'

/** A folder that Google Drive, OneDrive, Dropbox or a NAS program keeps in step. */
export const folderPlace = folder => ({
    list: () => platform.cloudFolder.list(folder),
    read: name => platform.cloudFolder.read(folder, name),
    write: (name, bytes) => platform.cloudFolder.write(folder, name, bytes),
    remove: name => platform.cloudFolder.remove(folder, name),
})

// ---- Google Drive, by way of its official interface
/* global __GOOGLE__ */
const BUILT_IN = typeof __GOOGLE__ === 'object' ? __GOOGLE__ : null
const HOSTS = { sign: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', api: 'https://www.googleapis.com' }
// only files that ReadExtra itself put there; nothing else in the drive is visible to it
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const FOLDER = 'ReadExtra', FOLDER_TYPE = 'application/vnd.google-apps.folder'
const problem = (code, message = code) => Object.assign(new Error(message), { code })

const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = n => base64url(crypto.getRandomValues(new Uint8Array(n)))
const form = values => new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString()
const text = data => new TextDecoder().decode(data)

export class GoogleDrive {
    #access = null
    #folder = null
    #ids = new Map()
    /** `account` is what is remembered: { refresh, email, id, secret }; `save` keeps it. */
    constructor(account, save, hosts) {
        this.account = account ?? {}
        this.save = save
        this.hosts = { ...HOSTS, ...hosts }
    }
    get client() { return this.account.id ? { id: this.account.id, secret: this.account.secret } : BUILT_IN }
    get connected() { return !!this.account.refresh }

    async #token(values) {
        const { id, secret } = this.client
        const { status, data } = await platform.request({
            url: this.hosts.token, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({ client_id: id, client_secret: secret, ...values }),
        })
        const answer = JSON.parse(text(data) || '{}')
        if (status !== 200) {
            if (answer.error === 'invalid_grant') throw problem('expired')
            throw problem('google', answer.error_description || answer.error || 'HTTP ' + status)
        }
        this.#access = { token: answer.access_token, until: Date.now() + ((answer.expires_in ?? 3600) - 120) * 1000 }
        return answer
    }
    /** Opens the browser; Google sends the answer straight back to this device. */
    async connect(done) {
        const verifier = random(48), state = random(18)
        const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
        const query = form({ client_id: this.client.id, response_type: 'code', scope: SCOPE, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent', state })
        const { redirect, code, error } = await platform.signIn({ url: `${this.hosts.sign}?${query}&redirect_uri={redirect}`, state, done })
        if (!code) throw problem('refused', error || 'no answer')
        const answer = await this.#token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect })
        if (answer.scope && !answer.scope.includes(SCOPE)) throw problem('scope')
        if (!answer.refresh_token) throw problem('google', 'no refresh token')
        this.account = { ...this.account, refresh: answer.refresh_token }
        const about = await this.#json('GET', '/drive/v3/about?fields=user(emailAddress)').catch(() => null)
        this.account.email = about?.user?.emailAddress ?? ''
        this.save(this.account)
    }
    async disconnect() {
        const { refresh, id, secret } = this.account
        this.account = id ? { id, secret } : {}
        this.#access = this.#folder = null
        this.#ids.clear()
        this.save(this.account)
        if (refresh) await platform.request({ url: this.hosts.revoke, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ token: refresh }) }).catch(() => {})
    }

    async #call(method, path, { body, type, again } = {}) {
        if (!this.connected) throw problem('expired')
        if (!this.#access || this.#access.until < Date.now()) await this.#token({ grant_type: 'refresh_token', refresh_token: this.account.refresh })
        const { status, data } = await platform.request({
            url: this.hosts.api + path, method, headers: { authorization: 'Bearer ' + this.#access.token, ...(type && { 'content-type': type }) }, body,
        })
        if (status === 401 && !again) { this.#access = null; return this.#call(method, path, { body, type, again: true }) }
        if (status >= 400) {
            let message = 'HTTP ' + status
            try { message = JSON.parse(text(data)).error.message ?? message } catch { /* not JSON */ }
            throw problem(status === 404 ? 'missing' : 'google', message)
        }
        return data
    }
    async #json(...args) { return JSON.parse(text(await this.#call(...args))) }

    async #home() {
        if (this.#folder) return this.#folder
        const q = `name='${FOLDER}' and mimeType='${FOLDER_TYPE}' and trashed=false`
        const { files } = await this.#json('GET', '/drive/v3/files?' + form({ q, fields: 'files(id)', orderBy: 'createdTime' }))
        return this.#folder = files[0]?.id ?? (await this.#json('POST', '/drive/v3/files?fields=id', { type: 'application/json', body: JSON.stringify({ name: FOLDER, mimeType: FOLDER_TYPE }) })).id
    }
    async list() {
        const home = await this.#home()
        const out = []
        let pageToken
        do {
            const answer = await this.#json('GET', '/drive/v3/files?' + form({ q: `'${home}' in parents and trashed=false`, fields: 'nextPageToken,files(id,name,modifiedTime)', pageSize: '1000', pageToken }))
            for (const { id, name, modifiedTime } of answer.files) if (/^readextra-/.test(name)) {
                this.#ids.set(name, id)
                out.push({ name, time: Date.parse(modifiedTime) || 0 })
            }
            pageToken = answer.nextPageToken
        } while (pageToken)
        return out
    }
    async read(name) {
        if (!this.#ids.has(name)) await this.list()
        if (!this.#ids.has(name)) throw problem('missing')
        return this.#call('GET', `/drive/v3/files/${this.#ids.get(name)}?alt=media`)
    }
    async write(name, bytes) {
        const type = name.endsWith('.jpg') ? 'image/jpeg' : 'application/json'
        if (!this.#ids.has(name)) await this.list()
        const id = this.#ids.get(name)
        if (id) return void await this.#call('PATCH', `/upload/drive/v3/files/${id}?uploadType=media`, { body: bytes, type })
        const edge = 'rx' + random(12), encode = part => new TextEncoder().encode(part)
        const head = encode(`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [await this.#home()] })}\r\n--${edge}\r\nContent-Type: ${type}\r\n\r\n`)
        const tail = encode(`\r\n--${edge}--`)
        const body = new Uint8Array(head.length + bytes.length + tail.length)
        body.set(head)
        body.set(bytes, head.length)
        body.set(tail, head.length + bytes.length)
        const made = await this.#json('POST', '/upload/drive/v3/files?uploadType=multipart&fields=id', { body, type: `multipart/related; boundary=${edge}` })
        this.#ids.set(name, made.id)
    }
    /** Into Google's bin, where it can still be found for a while. */
    async remove(name) {
        const id = this.#ids.get(name)
        if (!id) return
        await this.#call('PATCH', `/drive/v3/files/${id}`, { type: 'application/json', body: JSON.stringify({ trashed: true }) })
        this.#ids.delete(name)
    }
}
