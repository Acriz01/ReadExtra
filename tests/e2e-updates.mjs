// No real network, signing key or package installer is used.
// ELECTRON=... node tests/e2e-updates.mjs
import assert from 'node:assert/strict'
import { launch } from './run.mjs'

const { app, page } = await launch({ folders: [], settings: { language: 'zh-Hant' }, android: true })
try {
    await page.evaluate(() => {
        const call = RxAndroid.call
        globalThis.updateCalls = []
        RxAndroid.call = (id, method, json) => {
            if (method !== 'request' && !method.startsWith('update-')) return call(id, method, json)
            updateCalls.push(method)
            const reply = data => queueMicrotask(() => rxEvent('reply', { id, ...data }))
            if (method === 'request') {
                const version = '99.99.99'
                const name = 'ReadExtra-' + version + '-android.apk'
                const asset = { name, size: 100, digest: 'sha256:' + 'a'.repeat(64), state: 'uploaded',
                    browser_download_url: 'https://github.com/Acriz01/ReadExtra/releases/download/v' + version + '/' + name }
                const release = { tag_name: 'v' + version, assets: [asset], prerelease: true, body: '<b>Notes</b>' }
                const bytes = new TextEncoder().encode(JSON.stringify([release]))
                ;(globalThis.rxBlobs ??= {})[id] = bytes
                return reply({ status: 200, blob: id })
            }
            if (method === 'update-permission') return reply(globalThis.allowTest ? {} : { error: 'permission' })
            if (method === 'update-install') {
                globalThis.finishUpdateTest = () => reply({ error: 'cancelled' })
                return rxEvent('update-progress', { done: 50 })
            }
            if (method === 'update-cancel') { finishUpdateTest(); reply({}) }
        }
        readextra.library.openSettings()
    })
    const calls = () => page.evaluate(() => updateCalls)
    assert.deepEqual(await calls(), [])
    await page.click('.check-update')
    await page.waitForSelector('.update-notes')
    assert.deepEqual(await calls(), ['request'])
    assert.equal(await page.locator('.update-notes').innerText(), '<b>Notes</b>')
    await page.click('.update .primary')
    await page.waitForFunction(() => document.querySelector('.update').textContent.includes('尚未允許'))
    assert.deepEqual(await calls(), ['request', 'update-permission'])
    await page.evaluate(() => { globalThis.allowTest = true })
    await page.click('.update .primary')
    await page.waitForSelector('.update-notes')
    await page.click('.update .primary')
    await page.waitForFunction(() => document.querySelector('.update progress').value === .5)
    await page.keyboard.press('Escape')
    assert.deepEqual((await calls()).slice(-3), ['update-permission', 'update-install', 'update-cancel'])
    console.log('Manual update, permission denial, plain text, progress and cancellation passed')
} finally { await app.close() }

