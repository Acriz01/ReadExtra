// Search inside a book. Like the library search it does not care about
// Traditional or Simplified, letter case or full width.
import { fold } from '../text/normalize.js'

const AROUND = 24

/** All places where `query` occurs in `text`: [{ start, end, before, match, after }] */
export const findInText = (text, query, limit = Infinity) => {
    const needle = fold(query.trim())
    const out = []
    if (!needle) return out
    const hay = fold(text)
    for (let at = hay.indexOf(needle); at >= 0 && out.length < limit; at = hay.indexOf(needle, at + needle.length)) {
        const end = at + needle.length
        out.push({
            start: at, end,
            before: (at > AROUND ? '…' : '') + text.slice(Math.max(0, at - AROUND), at).trimStart(),
            match: text.slice(at, end),
            after: text.slice(end, end + AROUND * 2).trimEnd() + (end + AROUND * 2 < text.length ? '…' : ''),
        })
    }
    return out
}
