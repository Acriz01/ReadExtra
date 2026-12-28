// Formulas: Word has a language of its own for them, browsers read MathML.
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const kid = (el, name) => [...el?.children ?? []].find(c => c.localName === name)
const kids = (el, name) => [...el?.children ?? []].filter(c => c.localName === name)
const val = (el, name) => { const it = kid(el, name); return it ? it.getAttribute('m:val') ?? it.getAttribute('w:val') ?? '' : undefined }
const isOn = (el, name) => { const v = val(el, name); return v !== undefined && !/^(0|off|false)$/.test(v) }

const tokens = (text, plain) => plain ? `<mtext>${esc(text)}</mtext>`
    : [...text.matchAll(/\d+(?:\.\d+)?|\s+|[^\s\d]/gu)].map(([t]) => /^\d/.test(t) ? `<mn>${t}</mn>` : /^\s/.test(t) ? '<mspace width=".25em"></mspace>' : /\p{L}/u.test(t) ? `<mi>${esc(t)}</mi>` : `<mo>${esc(t)}</mo>`).join('')
const fence = sign => `<mo stretchy="true" fence="true">${esc(sign)}</mo>`
const row = el => `<mrow>${el ? inside(el) : ''}</mrow>`
const inside = el => [...el.children].map(node).join('')

const node = el => {
    const e = kid(el, 'e'), pr = kid(el, `${el.localName}Pr`)
    switch (el.localName) {
        case 'r': {
            const text = kids(el, 't').map(t => t.textContent).join(''), r = kid(el, 'rPr')
            return tokens(text, isOn(r, 'nor'))
        }
        case 'f': {
            const type = val(pr, 'type'), top = row(kid(el, 'num')), below = row(kid(el, 'den'))
            return type === 'lin' || type === 'skw' ? `${top}<mo>/</mo>${below}` : `<mfrac${type === 'noBar' ? ' linethickness="0"' : ''}>${top}${below}</mfrac>`
        }
        case 'sSup': return `<msup>${row(e)}${row(kid(el, 'sup'))}</msup>`
        case 'sSub': return `<msub>${row(e)}${row(kid(el, 'sub'))}</msub>`
        case 'sSubSup': return `<msubsup>${row(e)}${row(kid(el, 'sub'))}${row(kid(el, 'sup'))}</msubsup>`
        case 'sPre': return `<mmultiscripts>${row(e)}<mprescripts></mprescripts>${row(kid(el, 'sub'))}${row(kid(el, 'sup'))}</mmultiscripts>`
        case 'rad': return isOn(pr, 'degHide') || !kid(el, 'deg')?.textContent ? `<msqrt>${row(e)}</msqrt>` : `<mroot>${row(e)}${row(kid(el, 'deg'))}</mroot>`
        case 'nary': {
            const sign = val(pr, 'chr') ?? '∫', beside = (val(pr, 'limLoc') ?? (sign === '∫' ? 'subSup' : 'undOvr')) === 'subSup'
            const low = !isOn(pr, 'subHide'), high = !isOn(pr, 'supHide'), base = `<mo largeop="true">${esc(sign)}</mo>`
            const [both, under, over] = beside ? ['msubsup', 'msub', 'msup'] : ['munderover', 'munder', 'mover']
            const signed = low && high ? `<${both}>${base}${row(kid(el, 'sub'))}${row(kid(el, 'sup'))}</${both}>` : low ? `<${under}>${base}${row(kid(el, 'sub'))}</${under}>` : high ? `<${over}>${base}${row(kid(el, 'sup'))}</${over}>` : base
            return signed + row(e)
        }
        case 'd': return `<mrow>${fence(val(pr, 'begChr') ?? '(')}${kids(el, 'e').map(row).join(fence(val(pr, 'sepChr') ?? '|'))}${fence(val(pr, 'endChr') ?? ')')}</mrow>`
        case 'm': return `<mtable>${kids(el, 'mr').map(r => `<mtr>${kids(r, 'e').map(c => `<mtd>${row(c)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`
        case 'eqArr': return `<mtable columnalign="left">${kids(el, 'e').map(c => `<mtr><mtd>${row(c)}</mtd></mtr>`).join('')}</mtable>`
        case 'func': return `${row(kid(el, 'fName'))}<mo>&#x2061;</mo>${row(e)}`
        case 'limLow': return `<munder>${row(e)}${row(kid(el, 'lim'))}</munder>`
        case 'limUpp': return `<mover>${row(e)}${row(kid(el, 'lim'))}</mover>`
        case 'acc': return `<mover accent="true">${row(e)}<mo>${esc({ '\u0302': '^', '\u0303': '~', '\u0304': '¯', '\u0305': '¯', '\u0307': '˙', '\u0308': '¨', '\u20d7': '→', '\u20d6': '←' }[val(pr, 'chr') ?? '\u0302'] ?? val(pr, 'chr'))}</mo></mover>`
        case 'bar': return val(pr, 'pos') === 'top' ? `<mover>${row(e)}<mo>¯</mo></mover>` : `<munder>${row(e)}<mo>_</mo></munder>`
        case 'groupChr': { const sign = `<mo stretchy="true">${esc(val(pr, 'chr') ?? '⏟')}</mo>`; return val(pr, 'pos') === 'top' ? `<mover>${row(e)}${sign}</mover>` : `<munder>${row(e)}${sign}</munder>` }
        case 'phant': return isOn(pr, 'show') || val(pr, 'show') === undefined ? row(e) : `<mphantom>${row(e)}</mphantom>`
        case 'e': case 'box': case 'borderBox': case 'oMath': case 'num': case 'den': return inside(el)
        default: return /Pr$/.test(el.localName) ? '' : inside(el)
    }
}
/** `el` is an oMath; a formula on a line of its own is shown larger. */
export const mathML = (el, own) => `<math${own ? ' display="block"' : ''}>${row(el)}</math>`
