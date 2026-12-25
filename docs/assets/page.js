(() => {
// Runs on the public page. Everything important works without it.
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)]
const root = document.documentElement, { lang } = root, T = JSON.parse($('#texts').textContent)

// first visit: the page in the language of the browser
try {
    if (!sessionStorage.rx) {
        sessionStorage.rx = 1
        const wish = navigator.language, want = /^zh/i.test(wish) ? /hans|-(cn|sg|my)$/i.test(wish) && !/hant/i.test(wish) ? 'zh-Hans' : 'zh-Hant' : 'en'
        const from = document.referrer && new URL(document.referrer).host === location.host
        if (lang === 'zh-Hant' && want !== lang && !from) location.replace(want + '.html' + location.hash)
    }
} catch { /* private windows may refuse */ }

// ---- the button offers the version for this device
const ua = navigator.userAgent, phone = /iPhone|iPad|iPod/.test(ua) || /Mac/.test(ua) && navigator.maxTouchPoints > 1
const kind = /Android/.test(ua) ? 'apk' : /Mac/.test(ua) ? 'mac' : 'win'
const main = $('#main'), name = { win: 'Windows', mac: 'Mac', apk: 'Android' }
if (phone) $('#ios').hidden = false
main.lastChild.textContent = T.get.replace('{os}', name[kind])
main.href = $(`.files [data-kind=${kind}]`).href
// newer versions are found without changing this page
fetch('https://api.github.com/repos/Acriz01/ReadExtra/releases/latest').then(r => r.ok ? r.json() : null).then(release => {
    if (!release) return
    const end = { win: '-win.zip', mac: '-mac.zip', apk: '-android.apk' }
    for (const link of $$('.files [data-kind]')) {
        const file = release.assets.find(a => a.name.endsWith(end[link.dataset.kind]))
        if (file) link.href = file.browser_download_url
    }
    main.href = $(`.files [data-kind=${kind}]`).href
    $('#version').textContent = T.version.replace('{v}', release.tag_name.replace(/^v/, ''))
}).catch(() => {})

// how many people have given a star so far
fetch('https://api.github.com/repos/Acriz01/ReadExtra').then(r => r.ok ? r.json() : null).then(repo => {
    if (!repo?.stargazers_count) return
    $('#stars').textContent = repo.stargazers_count.toLocaleString()
    $('#stars').hidden = false
}).catch(() => {})

// ---- changing the style changes the whole page
const shot = $('#shot'), canvas = $('.back canvas')
const wear = style => {
    root.dataset.style = style
    for (const b of $$('.pick button')) b.setAttribute('aria-pressed', b.dataset.style === style)
    shot.src = `assets/${lang}-${style}.webp`
    shot.alt = T.shot.replace('{style}', T.style[style])
    if (style === 'glass') print()
}
for (const b of $$('.pick button')) {
    b.addEventListener('click', () => { wear(b.dataset.style); try { localStorage.rxStyle = b.dataset.style } catch { /* fine */ } })
    b.addEventListener('pointerenter', () => { new Image().src = `assets/${lang}-${b.dataset.style}.webp` }, { once: true })
}

// ---- the cover of the open book, printed in dots, as in the app
let cover = 'ginga'
const print = () => {
    const image = new Image()
    image.onload = () => {
        const w = innerWidth, h = innerHeight, step = 13, by = Math.min(2, devicePixelRatio || 1), c = Math.ceil(w / step) + 1, r = Math.ceil(h / step) + 1
        canvas.width = w * by; canvas.height = h * by
        const small = Object.assign(document.createElement('canvas'), { width: c, height: r }), pen = small.getContext('2d', { willReadFrequently: true })
        const s = Math.max(c / image.width, r / image.height)
        pen.drawImage(image, (c - image.width * s) / 2, (r - image.height * s) * .4, image.width * s, image.height * s)
        let picture
        try { picture = pen.getImageData(0, 0, c, r) } catch { return } // opened from the disk
        const d = picture.data, n = c * r
        const light = Array.from({ length: n }, (_, i) => (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255), sorted = [...light].sort((a, b) => a - b)
        const low = sorted[n * .04 | 0], range = Math.max(.12, sorted[n * .96 | 0] - low), dark = (sorted[n * .5 | 0] - low) / range < .5
        const out = canvas.getContext('2d')
        out.scale(by, by)
        const tones = []
        for (let i = 0; i < n; i++) { const rgb = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], most = Math.max(...rgb, 1); tones.push(rgb.map(v => Math.round(v * Math.min(1, .5 / Math.max(light[i], .01))))); for (let k = 0; k < 3; k++) d[i * 4 + k] = [240, 243, 247][k] * .84 + rgb[k] / most * 255 * .16 }
        pen.putImageData(picture, 0, 0)
        out.fillStyle = '#eaeef6'; out.fillRect(0, 0, w, h)
        out.filter = 'blur(26px)'; out.drawImage(small, -40, -40, w + 80, h + 80); out.filter = 'none'
        for (let i = 0; i < n; i++) {
            const level = Math.max(0, Math.min(1, (light[i] - low) / range))
            out.fillStyle = `rgb(${tones[i].join(' ')} / .3)`
            out.beginPath(); out.arc(i % c * step, Math.floor(i / c) * step, ((dark ? level : 1 - level) ** 1.2 * .32 + .07) * step, 0, 7); out.fill()
        }
    }
    image.src = `assets/cover-${cover}.webp`
}
let timer
addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => root.dataset.style === 'glass' && print(), 200) })

// ---- searching, with a small part of the table the app uses
const same = Object.fromEntries('红紅楼樓梦夢西西游遊记記水水浒滸传傳聊聊斋齋志誌异異古古观觀经經浮浮残殘呐吶猫貓铁鐵银銀漱漱贤賢蒲蒲龄齡吴吳调調侯侯刘劉鹗鶚复復鲁魯'.match(/../gu).map(p => [p[1], p[0]]))
const fold = s => [...s.toLowerCase()].map(ch => same[ch] ?? ch).join('').replace(/[\s'’.\-]/g, '')
const input = $('#try'), shelf = $('.books'), books = $$('.books figure')
const none = Object.assign(document.createElement('p'), { textContent: T.none, hidden: true })
shelf.append(none)
const search = () => {
    const words = input.value.split(/\s+/).map(fold).filter(Boolean)
    let found = 0
    for (const b of books) { b.hidden = !words.every(w => fold(b.dataset.name).includes(w)); found += !b.hidden }
    none.hidden = found > 0
}
input.addEventListener('input', search)
for (const b of $$('.tries button')) b.addEventListener('click', () => { input.value = b.textContent; search() })
for (const b of books) { const image = $('img', b); image.addEventListener('click', () => { cover = b.dataset.id; if (root.dataset.style === 'glass') print() }) }

for (const code of $$('.code')) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: T.copy })
    b.addEventListener('click', () => navigator.clipboard.writeText($('pre', code).textContent).then(() => { b.textContent = T.copied; setTimeout(() => { b.textContent = T.copy }, 1600) }))
    code.append(b)
}
let last
try { last = localStorage.rxStyle } catch { /* fine */ }
wear(T.style[last] ? last : 'glass')
})()
