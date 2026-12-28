// Packs the desktop app: node scripts/pack-desktop.mjs win32 x64 | darwin arm64
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises'
import path from 'node:path'

const [platform = 'win32', arch = 'x64'] = process.argv.slice(2)
const { version, devDependencies } = JSON.parse(await readFile('package.json', 'utf8'))
execFileSync(process.execPath, ['scripts/build-app.mjs', '--release'], { stdio: 'inherit' })

const documents = [
    ['EPUB', ['epub'], 'org.idpf.epub-container'], ['PDF', ['pdf'], 'com.adobe.pdf'], ['Text', ['txt'], 'public.plain-text'],
    ['Kindle', ['mobi', 'azw', 'azw3', 'prc'], null], ['FictionBook', ['fb2'], null], ['Comic', ['cbz'], null], ['Word', ['docx', 'docm', 'doc'], null],
].map(([name, extensions, type]) => ({
    CFBundleTypeName: name, CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate',
    ...(type ? { LSItemContentTypes: [type] } : { CFBundleTypeExtensions: extensions }),
}))
const [dir] = await packager({
    dir: '.', out: 'release/.work', name: 'ReadExtra', platform, arch, overwrite: true, asar: true, prune: true,
    electronVersion: devDependencies.electron, electronZipDir: process.env.ELECTRON_ZIPS || undefined,
    icon: platform === 'darwin' ? 'assets/icon.icns' : 'assets/icon.ico', appVersion: version, appCopyright: 'Acriz Lu',
    ignore: file => file !== '' && !/^\/(package\.json|desktop(\/|$)|app$|app\/dist(\/|$)|assets$|assets\/icon\.png$)/.test(file),
    win32metadata: { CompanyName: 'Acriz Lu', FileDescription: 'ReadExtra', ProductName: 'ReadExtra', InternalName: 'ReadExtra' },
    appBundleId: 'com.acriz.readextra', appCategoryType: 'public.app-category.books', darwinDarkModeSupport: true,
    extendInfo: { CFBundleDocumentTypes: documents, CFBundleLocalizations: ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko', 'de', 'fr', 'es'], NSHumanReadableCopyright: 'Acriz Lu' },
})
await cp('THIRD-PARTY.txt', path.join(dir, 'THIRD-PARTY.txt'))
// Electron keeps its own licence in LICENSE
await cp('LICENSE', path.join(dir, 'LICENSE-ReadExtra.txt'))

const target = `release/ReadExtra-${version}-${platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : platform}`
await rm(target, { recursive: true, force: true })
if (platform === 'darwin') {
    // interface texts of Chromium itself: three languages are enough
    const frameworks = path.join(dir, 'ReadExtra.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources')
    for (const name of await readdir(frameworks))
        if (name.endsWith('.lproj') && !/^(en|zh_TW|zh_CN|ja|ko|de|fr|es)\.lproj$/.test(name)) await rm(path.join(frameworks, name), { recursive: true })
    // Apple silicon only starts signed programs; an ad-hoc signature is enough for private use
    if (process.env.RCODESIGN) execFileSync(process.env.RCODESIGN, ['sign', path.join(dir, 'ReadExtra.app')], { stdio: 'inherit' })
} else {
    const locales = path.join(dir, 'locales')
    for (const name of await readdir(locales)) if (!/^(en-US|zh-TW|zh-CN|ja|ko|de|fr|es)\.pak$/.test(name)) await rm(path.join(locales, name))
}
await rename(dir, target)
await rm('release/.work', { recursive: true, force: true })
console.log(target)
