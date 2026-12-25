// Stands in for Mozilla's servers (translation packs) and for Google (sign-in and Drive).
// Usage: node tests/mock-server.mjs [port]
// Packs are optional: records.json and registry.json in the current folder, in the form of Mozilla's two lists, with the files they name.
import http from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
const port = Number(process.argv[2] ?? 8890), base = `http://127.0.0.1:${port}`
const drive = globalThis.drive = { files: new Map(), codes: new Map(), log: [], n: 0, valid: new Set(), refresh: new Set() }
const read = req => new Promise(r => { const c = []; req.on('data', d => c.push(d)).on('end', () => r(Buffer.concat(c))) })
http.createServer(async (req, res) => {
    const url = new URL(req.url, base), p = url.pathname, q = url.searchParams
    const json = (v, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    const body = await read(req)
    if (p === '/v1/') return json({ capabilities: { attachments: { base_url: base + '/firefox/' } } })
    if (p.endsWith('/translations-models-v2/records')) return json(existsSync('records.json') ? JSON.parse(readFileSync('records.json')) : { data: [] })
    // like the real server, the one of Firefox refuses programs built on Chromium
    if (p.startsWith('/firefox/')) return json({}, 406)
    if (p === '/registry.json') return json(existsSync('registry.json') ? { ...JSON.parse(readFileSync('registry.json')), baseUrl: base + '/files' } : { models: {} })
    if (p.startsWith('/files/')) { const f = p.slice(7); if (!existsSync(f)) return json({}, 404); let b = readFileSync(f); if (drive.damage) { b = Buffer.from(b); b[100] ^= 1 } res.writeHead(200, { 'content-length': b.length }); let i = 0; const step = () => { if (i >= b.length) return res.end(); res.write(b.subarray(i, i += 4e6)); setTimeout(step, drive.slow ?? 5) }; return step() }
    if (p === '/log') return json(drive.log.splice(0))
    if (p === '/set') { Object.assign(drive, JSON.parse(body)); if (drive.revoke) { drive.valid.clear(); drive.refresh.clear(); drive.revoke = false } return json({}) }
    if (p === '/names') return json([...drive.files.values()].map(f => [f.name, !!f.trashed, f.data?.length ?? 0]))
    if (p === '/raw') return res.end([...drive.files.values()].find(f => f.name === q.get('name')).data)
    drive.log.push(`${req.method} ${p}`)
    // ---- Google
    if (p === '/auth') {
        for (const need of ['client_id', 'redirect_uri', 'code_challenge', 'state', 'scope']) if (!q.get(need)) return json({ error: 'missing ' + need }, 400)
        const code = 'c' + ++drive.n
        drive.codes.set(code, { challenge: q.get('code_challenge'), redirect: q.get('redirect_uri'), client: q.get('client_id') })
        res.writeHead(302, { location: drive.deny ? `${q.get('redirect_uri')}/?error=access_denied&state=${q.get('state')}` : `${q.get('redirect_uri')}/?code=${code}&state=${q.get('state')}` })
        return res.end()
    }
    if (p === '/token') {
        const f = new URLSearchParams(body.toString())
        if (f.get('grant_type') === 'authorization_code') {
            const c = drive.codes.get(f.get('code'))
            const ok = c && c.redirect === f.get('redirect_uri') && c.client === f.get('client_id') && createHash('sha256').update(f.get('code_verifier')).digest('base64url') === c.challenge
            if (!ok) return json({ error: 'invalid_grant' }, 400)
            const r = 'r' + ++drive.n; drive.refresh.add(r)
            const a = 'a' + ++drive.n; drive.valid.add(a)
            return json({ access_token: a, refresh_token: r, expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.file', token_type: 'Bearer' })
        }
        if (!drive.refresh.has(f.get('refresh_token'))) return json({ error: 'invalid_grant' }, 400)
        const a = 'a' + ++drive.n; drive.valid.add(a)
        return json({ access_token: a, expires_in: 3600, token_type: 'Bearer' })
    }
    if (p === '/revoke') return json({})
    if (!drive.valid.has((req.headers.authorization ?? '').replace('Bearer ', ''))) return json({ error: { message: 'Invalid Credentials' } }, 401)
    if (p === '/drive/v3/about') return json({ user: { emailAddress: 'reader@example.com' } })
    const show = f => ({ id: f.id, name: f.name, modifiedTime: new Date(f.time).toISOString() })
    if (p === '/drive/v3/files' && req.method === 'GET') {
        const query = q.get('q'), parent = query.match(/'([^']+)' in parents/)?.[1], name = query.match(/name='([^']+)'/)?.[1]
        return json({ files: [...drive.files.values()].filter(f => !f.trashed && (!parent || f.parents?.includes(parent)) && (!name || f.name === name)).map(show) })
    }
    const put = (meta, data) => { const f = { id: 'f' + ++drive.n, time: Date.now(), ...meta, data }; drive.files.set(f.id, f); return f }
    if (p === '/drive/v3/files' && req.method === 'POST') return json(show(put(JSON.parse(body))))
    if (p === '/upload/drive/v3/files' && req.method === 'POST') {
        const edge = req.headers['content-type'].match(/boundary=(.+)$/)[1], s = body.toString('latin1'), parts = s.split('--' + edge)
        const cut = x => x.slice(x.indexOf('\r\n\r\n') + 4, -2)
        return json(show(put(JSON.parse(Buffer.from(cut(parts[1]), 'latin1').toString()), Buffer.from(cut(parts[2]), 'latin1'))))
    }
    const id = p.split('/').at(-1), f = drive.files.get(id)
    if (!f) return json({ error: { message: 'not found' } }, 404)
    if (p.startsWith('/upload/') && req.method === 'PATCH') { f.data = body; f.time = Date.now(); return json(show(f)) }
    if (req.method === 'PATCH') { Object.assign(f, JSON.parse(body)); return json(show(f)) }
    if (req.method === 'GET') return res.end(f.data)
    json({}, 400)
}).listen(port, '127.0.0.1', () => console.log('mock ready'))
