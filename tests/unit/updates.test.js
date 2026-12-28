import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import releases from '../../desktop/releases.cjs'
import desktop from '../../desktop/updates.cjs'

const { PAGE, selectRelease } = releases
const bytes = Buffer.from('ReadExtra demo')
const sha256 = createHash('sha256').update(bytes).digest('hex')
function release(v, suffix = 'android.apk', props = {}) {
    const name = 'ReadExtra-' + v + '-' + suffix
    return { tag_name: 'v' + v, draft: false, prerelease: true, assets: [{
        name, browser_download_url: PAGE + '/download/v' + v + '/' + name,
        digest: 'sha256:' + sha256, size: bytes.length, state: 'uploaded', ...props,
    }] }
}

test('manual check includes numeric pre-releases, ignores drafts and never downgrades', () => {
    const list = [release('0.7.2'), release('0.7.11'), release('0.7.9'),
        { ...release('1.0.0'), draft: true }, release('../2'), release('0.8.0', 'win.zip')]
    const result = selectRelease(list, '0.7.1', 'android')
    assert.equal(result.version, '0.7.11')
    assert.equal(result.preview, true)
    assert.equal(selectRelease(list, '0.8.0', 'android'), null)
    assert.equal(selectRelease(list, '0.7.1', 'win32').version, '0.8.0')
    assert.throws(() => selectRelease(list, '0.7.1', 'darwin'), /asset/)
    assert.equal(selectRelease([release('0.7.1', 'mac.zip')], '0.7.0', 'darwin').name, 'ReadExtra-0.7.1-mac.zip')
})

test('ignore partial uploads, unrelated origins, unknown checksums and invalid metadata', () => {
    for (const wrong of [{ size: 0 }, { size: 1073741825 }, { size: 1.5 }, { digest: null },
        { digest: 'sha256:bad' }, { state: 'new' }, { browser_download_url: 'https://example.org/file' }])
        assert.throws(() => selectRelease([release('1.0.0', undefined, wrong)], '0.7.1', 'android'), /asset/)
    assert.throws(() => selectRelease({}, '0.7.1', 'android'), /release/)
})

test('verify the exact bytes before extraction and stop an interrupted download', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'rx-update-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const offer = selectRelease([release('1.1.1', 'win.zip')], '0.7.1', 'win32')
    const run = (name, body, signal = new AbortController().signal) => desktop.download(path.join(root, name), offer, signal,
        () => {}, async url => ({ status: 200, url, body }))
    await run('valid', [bytes.subarray(0, 4), bytes.subarray(4)])
    assert.deepEqual(await readFile(path.join(root, 'valid')), bytes)
    await assert.rejects(run('short', [bytes.subarray(1)]), /verify/)
    await assert.rejects(run('corrupt', [Buffer.alloc(bytes.length)]), /verify/)
    await assert.rejects(run('extra', [bytes, bytes]), /verify/)
    await assert.rejects(run('stopped', [bytes], AbortSignal.abort()), /abort/i)
})

test('desktop package entries stay in the version directory', () => {
    desktop.validateList('app/\napp/book\n', 'app')
    for (const unsafe of ['app/../file', 'app/a\\b', 'other/file', 'app/C:/file', '/app/file'])
        assert.throws(() => desktop.validateList(unsafe, 'app'), /verify/)
})

