import test from 'node:test'
import assert from 'node:assert/strict'
import { paragraphsOf } from '../../app/src/book/paragraphs.js'

const line = (str, x, y, { size = 10, width = str.length * 5 } = {}) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, hasEOL: true })
test('PDF lines become paragraphs again', () => {
    const full = { width: 300 }
    assert.deepEqual(paragraphsOf([
        line('A Heading', 50, 700, { size: 18 }),
        line('The first paragraph runs over several lines and con-', 50, 670, full),
        line('tinues here with a word that was cut in two, then', 50, 656, full),
        line('it ends.', 50, 642, { width: 40 }),
        line('The second one starts on the next line and goes', 50, 628, full),
        line('on in the next column', 50, 614, full),
        line('without a break in the sentence.', 370, 670, { width: 200 }),
        line('12', 200, 40),
    ]), ['A Heading', 'The first paragraph runs over several lines and continues here with a word that was cut in two, then it ends.',
        'The second one starts on the next line and goes on in the next column without a break in the sentence.'])
})
test('Chinese lines are joined without spaces, indented paragraphs are kept apart', () => {
    assert.deepEqual(paragraphsOf([
        line('  這是第一段的第一行文字', 70, 700, { width: 280 }), line('這是第二行。', 50, 684, { width: 300 }), line('這是新的一段', 70, 668, { width: 280 }), line('的第二行。', 50, 652, { width: 90 }),
    ]), ['這是第一段的第一行文字這是第二行。', '這是新的一段的第二行。'])
})
