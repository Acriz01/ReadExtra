// Starts the real desktop app for the automated checks.
import { _electron } from 'playwright'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const launch = async ({ data = mkdtempSync(path.join(tmpdir(), 'rx-')), folders, settings, args = [], size = [1280, 840], android } = {}) => {
    if (folders) {
        const dir = path.join(data, 'library')
        const { mkdirSync } = await import('node:fs')
        mkdirSync(dir, { recursive: true })
        writeFileSync(path.join(dir, 'library.json'), JSON.stringify({ folders, shelves: [], books: [] }))
        if (settings) writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings))
        writeFileSync(path.join(data, 'window.json'), JSON.stringify({ width: size[0], height: size[1] }))
    }
    const app = await _electron.launch({
        executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--force-device-scale-factor=1', '.', ...args],
        env: { ...process.env, READEXTRA_DATA: data, LANG: 'zh_TW.UTF-8', LANGUAGE: 'zh_TW' },
    })
    const page = await app.firstWindow()
    if (android) {
        await page.addInitScript({ path: new URL('./android-mock.js', import.meta.url).pathname })
        await page.reload()
    }
    const log = []
    page.on('console', m => { if (['error', 'warning'].includes(m.type())) log.push(m.text()) })
    page.on('pageerror', e => log.push('PAGEERROR ' + (e.stack ?? e.message)))
    await page.waitForFunction(() => globalThis.readextra, null, { timeout: 20000 })
    return { app, page, log, data }
}
