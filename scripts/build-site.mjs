// Writes the public page into docs/, which GitHub Pages shows.
import { copyFile, readFile, stat, writeFile } from 'node:fs/promises'
import { LANGUAGES, TEXTS } from '../site/texts.mjs'

const REPO = 'https://github.com/Acriz01/ReadExtra'
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const file = { win: `ReadExtra-${version}-win.zip`, mac: `ReadExtra-${version}-mac.zip`, apk: `ReadExtra-${version}-android.apk` }
const fallback = { win: 252, mac: 227, apk: 112 }
const size = {}
for (const kind in file) size[kind] = await stat('release/' + file[kind]).then(s => Math.round(s.size / 1048576), () => fallback[kind])
const link = kind => `${REPO}/releases/download/v${version}/${file[kind]}`
// Chinese headings break after a comma, never inside a word
const breaks = s => s.replaceAll('，', '，<wbr>')
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// the name in dots, the same letters as in the app
const FONT = { R: [30, 17, 17, 30, 20, 18, 17], e: [0, 0, 14, 17, 31, 16, 14], a: [0, 0, 14, 1, 15, 17, 15], d: [1, 1, 13, 19, 17, 17, 15], E: [31, 16, 16, 30, 16, 16, 31], x: [0, 0, 17, 10, 4, 10, 17], t: [8, 8, 28, 8, 8, 9, 6], r: [0, 0, 22, 25, 16, 16, 16] }
const brand = `<svg viewBox="0 0 53 7" role="img" aria-label="ReadExtra">${[...'ReadExtra'].flatMap((letter, i) => FONT[letter].flatMap((row, y) => [0, 1, 2, 3, 4].filter(x => row & 16 >> x).map(x => `<circle cx="${i * 6 + x + .5}" cy="${y + .5}" r=".47"/>`))).join('')}</svg>`
const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const globe = icon('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>'), arrow = icon('<path d="M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5"/>')

const BOOKS = [['ginga', '銀河鉄道の夜 宮沢賢治'], ['hlm', '紅樓夢 曹雪芹'], ['moby', 'Moby-Dick Herman Melville'], ['shj', '山海經 佚名'], ['alice', "Alice's Adventures in Wonderland Lewis Carroll"], ['neko', '吾輩は猫である 夏目漱石'], ['shz', '水滸傳 施耐庵'], ['time', 'The Time Machine H. G. Wells'], ['xyj', '西遊記 吳承恩'], ['kafka', 'Die Verwandlung Franz Kafka'], ['lz', '聊齋志異 蒲松齡'], ['pride', 'Pride and Prejudice Jane Austen']]

export const commands = {
    win: `$v = "${version}"\ncurl.exe -L -O "${REPO}/releases/download/v$v/ReadExtra-$v-win.zip"\ntar.exe -xf "ReadExtra-$v-win.zip"\n& ".\\ReadExtra-$v-win\\ReadExtra.exe"`,
    mac: `v=${version}\ncurl -L -O "${REPO}/releases/download/v$v/ReadExtra-$v-mac.zip"\nunzip -q "ReadExtra-$v-mac.zip"\nopen "ReadExtra-$v-mac/ReadExtra.app"`,
}
const page = (code, T) => `<!DOCTYPE html>
<html lang="${code}" data-style="glass">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(T.title)}</title><meta name="description" content="${esc(T.about)}">
<meta property="og:title" content="${esc(T.title)}"><meta property="og:description" content="${esc(T.about)}"><meta property="og:image" content="https://acriz01.github.io/ReadExtra/assets/card.jpg"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="assets/icon.png"><link rel="stylesheet" href="assets/style.css">
${LANGUAGES.map(l => `<link rel="alternate" hreflang="${l.code}" href="https://acriz01.github.io/ReadExtra/${l.file === 'index.html' ? '' : l.file}">`).join('')}
</head>
<body>
<div class="back" aria-hidden="true"><canvas></canvas></div>
<div class="wrap">
<div class="plain"><header class="top"><a class="brand" href="${LANGUAGES.find(l => l.code === code).file}">${brand}</a>
<nav><a href="#features">${T.nav[0]}</a><a href="#download">${T.nav[1]}</a><a href="${REPO}">${T.nav[2]}</a></nav>
<details class="globe"><summary aria-label="${T.language}">${globe}${LANGUAGES.find(l => l.code === code).name}</summary><ul>${LANGUAGES.map(l => `<li><a href="${l.file}" lang="${l.code}"${l.code === code ? ' aria-current="page"' : ''}>${l.name}</a></li>`).join('')}</ul></details></header></div>
<main>
<div class="hero"><h1>${T.h1.map(line => `<span>${line}</span>`).join('')}</h1><p class="lead">${T.lead}</p>
<div class="get"><a class="btn" id="main" href="${link('win')}">${arrow}${T.get.replace('{os}', 'Windows')}</a><a class="star" href="${REPO}">${icon('<path d="m12 2.6 2.9 5.9 6.5.95-4.7 4.6 1.1 6.45L12 17.45 6.2 20.5l1.1-6.45-4.7-4.6 6.5-.95z"/>')}${T.star}<b id="stars" hidden></b></a><a href="#download">${T.others}</a><span id="ios" hidden>${T.ios}</span></div>
<p class="early"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3M12 9v4m0 4h.01"/></svg><span><b>${T.early[0]}</b>　${T.early[1]} <a href="${REPO}/issues">${T.early[2]}</a></span></p>
<div class="pick" role="group" aria-label="${T.styles}"><p>${T.styles}</p>${Object.entries(T.style).map(([id, name]) => `<button type="button" data-style="${id}" aria-pressed="${id === 'glass'}"><i class="i-${id}"></i>${name}</button>`).join('')}</div>
<div class="window"><img id="shot" src="assets/${code}-glass.webp" width="1440" height="900" alt="${esc(T.shot.replace('{style}', T.style.glass))}"></div></div>

<section id="features"><div class="card two"><div><h2>${breaks(T.find[0])}</h2><p>${T.find[1]}</p></div>
<div class="demo"><input id="try" type="search" placeholder="${T.try}" aria-label="${T.try}" autocomplete="off"><div class="tries">${T.tries.map(t => `<button type="button">${t}</button>`).join('')}</div>
<div class="books">${BOOKS.map(([id, name]) => `<figure data-id="${id}" data-name="${esc(name)}"><img src="assets/cover-${id}.webp" width="220" height="312" loading="lazy" alt="${esc(name)}"></figure>`).join('')}</div></div></div></section>

<section><div class="plain words"><h2>${T.translate[0]}</h2><p class="lead">${T.translate[1]}</p><p class="note">${T.translate[2]}</p></div>
<div class="window"><img src="assets/${code}-translate.webp" width="1440" height="900" loading="lazy" alt="${esc(T.translateShot)}"></div></section>

<section><div class="plain words"><h2>${breaks(T.phone[0])}</h2><p class="lead">${T.phone[1]}</p></div>
<div class="phones">${['phone', 'phone-wood', 'phone-listen'].map((id, i) => `<img src="assets/${code}-${id}.webp" width="640" height="1250" loading="lazy" alt="${esc(T.phoneShots[i])}">`).join('')}</div></section>

<section><div class="card"><h2>${T.more}</h2><dl class="facts">${T.facts.map(([name, what]) => `<div><dt>${name}</dt><dd>${what}</dd></div>`).join('')}</dl>
<div class="formats"><b>${T.formats}</b>${['EPUB', 'PDF', 'Word', 'TXT', 'MOBI', 'AZW3', 'AZW', 'PRC', 'FB2', 'CBZ'].map(f => `<span>${f}</span>`).join('')}<p class="note">${T.noDrm}</p></div></div></section>

<section><div class="card"><h2>${breaks(T.safe)}</h2><div class="safe">${T.safeList.map(([name, what]) => `<div><h3>${name}</h3><p>${what}</p></div>`).join('')}</div></div></section>

<section id="download"><div class="card"><h2>${T.download}</h2><p class="note" id="version">${T.version.replace('{v}', version)}</p>
<ul class="files">${[['win', 'Windows'], ['mac', 'Mac'], ['apk', 'Android']].map(([kind, name]) => `<li><h3>${name}</h3><div><p>${T.need[kind]}</p><p>${T.how[kind]}</p></div><a class="btn" data-kind="${kind}" href="${link(kind)}">${arrow}${kind === 'apk' ? 'APK' : 'ZIP'}　${T.size.replace('{n}', size[kind])}</a></li>`).join('')}</ul>
<details class="fold"><summary>${T.warn}</summary><div><p>${T.warnText}</p><ul>${T.warnList.map(line => `<li>${line}</li>`).join('')}</ul></div></details>
<details class="fold"><summary>${T.shell}</summary><div><p>${T.shellNote}</p><div class="code"><pre>${esc(commands.win)}</pre></div><p>${T.shellNote2}</p><div class="code"><pre>${esc(commands.mac)}</pre></div></div></details>
<p><a href="${REPO}/releases">${T.all}</a></p></div></section>
</main>
<footer><div class="card"><ul><li><a href="${REPO}">GitHub</a></li><li><a href="${REPO}/issues">${T.foot}</a></li><li><a href="${REPO}/blob/main/LICENSE">${T.license}</a></li></ul><p>${T.langs}</p><p>${T.sample}</p></div></footer>
</div>
<script id="texts" type="application/json">${JSON.stringify({ get: T.get, version: T.version, shot: T.shot, style: T.style, none: T.none, copy: T.copy, copied: T.copied }).replace(/</g, '\\u003c')}</script>
<script src="assets/page.js" defer></script>
</body>
</html>
`
for (const name of ['rainforest', 'beach', 'reef', 'deepsea', 'space'])
    await copyFile('app/src/textures/' + name + '.webp', 'docs/assets/tx-' + name + '.webp')
for (const { code, file } of LANGUAGES) await writeFile('docs/' + file, page(code, TEXTS[code]))
await writeFile('docs/assets/style.css', (await readFile('site/style.css', 'utf8')).replaceAll('url(assets/', 'url('))
// a plain script, so that the page also works when it is opened from the disk
await writeFile('docs/assets/page.js', `(() => {\n${await readFile('site/page.js', 'utf8')}})()\n`)
await writeFile('docs/.nojekyll', '')
console.log('docs ready for', version)
