// Zips the sample plugins and writes a language file ready to be translated.
import { readFile, readdir, mkdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const out = path.resolve('release/plugins')
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
for (const entry of await readdir('plugins', { withFileTypes: true }))
    if (entry.isDirectory()) execFileSync('zip', ['-q', '-r', '-X', path.join(out, entry.name + '.zip'), '.'], { cwd: path.join('plugins', entry.name) })
const texts = JSON.parse(await readFile('app/src/i18n/en.json', 'utf8'))
await writeFile(path.join(out, 'language-template.json'), JSON.stringify({
    id: 'language-xx', name: 'My language', version: '1.0.0', author: '', api: 1, description: '',
    languages: [{ code: 'xx', name: 'My language', texts }],
}, null, 2))
console.log(await readdir(out))
