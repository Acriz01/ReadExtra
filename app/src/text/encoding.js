// Works out how a plain text file is encoded. Old Traditional Chinese files are
// usually Big5 and Simplified ones GBK; almost any byte sequence is "valid" in
// both, so the two readings are compared by how many everyday characters and
// punctuation marks they produce.
const COMMON = new Set((
    '的一是不了在人有我他這这個个們们中來来上大為为和國国地到以說说時时要就出會会可也你對对生能而子那得於于著着下自之年過过發发後后作裡里用道行所然家種种事成方多經经麼么去法學学如都同現现當当沒没動动面起看定天分還还進进好小部其些主樣样理心她本前開开但因只從从想實实日者意無无力它與与長长把機机十民第公此已工使情明性知全三又關关點点正業业外將将兩两高間间由問问很最重並并物手應应向頭头文體体美相見见被利什二等或新己身果加西月話话回特代內内信表化老給给位次門门任常先海教兒儿原東东聲声提立及比員员解水名真論论處处走義义各入幾几口認认條条平系氣气題题活爾尔更別别打女變变四神總总何電电數数安少報报才結结反受目太量再感建做接必場场件計计管期市直命山金指許许統统區区保至隊队形社便空決决治展馬马科司五基眼書书非則则聽听白卻却界達达光放強强像難难且權权思王完設设式色路記记南品住告類类求據据北邊边死張张該该交規规萬万取拉望覺觉術术領领共確确傳传師师觀观清今切院讓让識识帶带導导爭争運运笑吧嗎吗呢啊哦誰谁怎章節节卷，。！？、：；「」『』“”‘’（）《》…—'
))
const KANA = /[\u3041-\u3096\u30a1-\u30fa]/g

const decode = (bytes, encoding) => new TextDecoder(encoding).decode(bytes)

const isUTF8 = bytes => {
    // a sample may cut the last character in half
    for (let cut = 0; cut < 4; cut++) {
        try {
            new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytes.length - cut))
            return true
        } catch { /* try a shorter sample */ }
    }
    return false
}

const score = text => {
    let common = 0, bad = 0, wide = 0
    for (const ch of text) {
        const code = ch.codePointAt(0)
        if (code < 0x80) continue
        wide++
        if (COMMON.has(ch)) common++
        else if (code === 0xfffd || (code >= 0xe000 && code <= 0xf8ff)) bad++
    }
    return wide ? (common - bad * 4) / wide : 0
}

export const detectEncoding = buffer => {
    const all = new Uint8Array(buffer)
    if (all[0] === 0xef && all[1] === 0xbb && all[2] === 0xbf) return 'utf-8'
    if (all[0] === 0xff && all[1] === 0xfe) return 'utf-16le'
    if (all[0] === 0xfe && all[1] === 0xff) return 'utf-16be'

    const head = all.subarray(0, 64 * 1024)
    // UTF-16 without a byte order mark: a zero in every other byte of plain ASCII
    let even = 0, odd = 0
    for (let i = 0; i < Math.min(head.length, 4096); i++)
        if (head[i] === 0) i % 2 ? odd++ : even++
    if (odd > 20 && odd > even * 4) return 'utf-16le'
    if (even > 20 && even > odd * 4) return 'utf-16be'

    if (isUTF8(head)) {
        // the start can be pure ASCII while the story below is not
        if (all.length <= head.length) return 'utf-8'
        const middle = Math.floor(all.length / 2)
        let start = middle
        while (start < all.length && (all[start] & 0xc0) === 0x80 && start < middle + 4) start++
        if (isUTF8(all.subarray(start, start + 64 * 1024))) return 'utf-8'
    }

    // skip ahead to a part that has something to judge
    let from = 0
    while (from < all.length && all[from] < 0x80) from++
    const sample = all.subarray(from, from + 32 * 1024)
    if (!sample.length) return 'utf-8'

    const candidates = ['gb18030', 'big5'].map(encoding => {
        const text = decode(sample, encoding)
        return { encoding, score: score(text), text }
    })
    const sjis = decode(sample, 'shift_jis')
    const kana = (sjis.match(KANA) ?? []).length / Math.max(1, sjis.length)
    if (kana > 0.2 && !sjis.slice(0, 200).includes('\ufffd')) return 'shift_jis'
    candidates.sort((a, b) => b.score - a.score)
    if (candidates[0].score > 0.05) return candidates[0].encoding
    // nothing looks Chinese: most likely a Western single-byte file
    const high = sample.reduce((n, b) => n + (b >= 0x80 ? 1 : 0), 0) / sample.length
    return high < 0.1 ? 'windows-1252' : candidates[0].encoding
}

export const decodeText = buffer => decode(new Uint8Array(buffer), detectEncoding(buffer))
