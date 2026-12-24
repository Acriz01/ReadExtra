import test from 'node:test'
import assert from 'node:assert/strict'
import { asNewest, mergeAll, planChanges, takeSnapshot } from '../../app/src/cloud/merge.js'

const keyOf = book => book.k
const device = (books, more = {}) => ({ books, states: {}, shelves: [], goneShelves: {}, ...more })
const book = (id, k, more = {}) => ({ id, k, p: `/b/${k}.epub`, s: 100, t: k, a: '', ...more })
let n = 0
/** One round of keeping in step, the way the app does it. */
const sync = (here, ...others) => {
    const merged = mergeAll([takeSnapshot(here, keyOf), ...others.map(o => takeSnapshot(o, keyOf))])
    const plan = planChanges(here, merged, keyOf, () => 'new' + n++)
    const patches = new Map(plan.books.map(({ id, ...patch }) => [id, patch]))
    return { books: here.books.map(b => ({ ...b, ...patches.get(b.id) })), states: { ...here.states, ...plan.states }, ...plan.shelves, covers: plan.covers }
}

test('the later place in the book wins, in both directions', () => {
    const phone = device([book('p1', 'dune')], { states: { p1: { at: 'x', f: 0.6, last: 200 } } })
    const pc = device([book('c9', 'dune')], { states: { c9: { at: 'y', f: 0.2, last: 100 } } })
    assert.equal(sync(pc, phone).states.c9.f, 0.6)
    assert.equal(sync(phone, pc).states.p1.f, 0.6)
})
test('notes of both devices are kept, and a removed one stays removed', () => {
    const phone = device([book('p', 'a')], { states: { p: { marks: [{ at: '1', text: 'one', time: 10 }, { at: '2', text: 'two', time: 11 }] } } })
    const pc = device([book('c', 'a')], { states: { c: { marks: [{ at: '3', text: 'three', time: 12 }], gone: { 'marks:1': 20 } } } })
    assert.deepEqual(sync(pc, phone).states.c.marks.map(m => m.at), ['2', '3'])
    assert.deepEqual(sync(phone, pc).states.p.marks.map(m => m.at), ['2', '3'])
    // marked again afterwards: it is back
    phone.states.p.marks[0].time = 30
    assert.deepEqual(sync(pc, phone).states.c.marks.map(m => m.at).sort(), ['1', '2', '3'])
})
test('a book missing on one device leaves the other one alone', () => {
    const phone = device([]), pc = device([book('c', 'a', { fav: true, u: { fav: 5 } })], { states: { c: { at: 'q', f: 0.5, last: 9 } } })
    const after = sync(pc, phone)
    assert.equal(after.books.length, 1)
    assert.equal(after.states.c.f, 0.5)
    assert.equal(sync(phone, pc).books.length, 0, 'and nothing is added either')
})
test('shelves travel by name; renaming and deleting too', () => {
    const phone = device([book('p', 'a', { sh: ['s1'], u: { sh: 10 } })], { shelves: [{ id: 's1', name: '科幻', u: 10 }] })
    let pc = sync(device([book('c', 'a')]), phone)
    assert.equal(pc.shelves[0].name, '科幻')
    assert.deepEqual(pc.books[0].sh, [pc.shelves[0].id])
    // renamed on the phone
    const renamed = device([book('p', 'a', { sh: ['s1'], u: { sh: 20 } })], { shelves: [{ id: 's1', name: '太空', u: 20 }], goneShelves: { 科幻: 20 } })
    pc = sync(pc, renamed)
    assert.deepEqual(pc.shelves.map(s => s.name), ['太空'])
    assert.deepEqual(pc.books[0].sh, [pc.shelves[0].id])
    // deleted on the computer
    const deleted = { ...pc, books: [{ ...pc.books[0], sh: undefined, u: { sh: 30 } }], shelves: [], goneShelves: { ...pc.goneShelves, 太空: 30 } }
    const back = sync(renamed, deleted)
    assert.deepEqual(back.shelves, [])
    assert.equal(back.books[0].sh, undefined)
})
test('favourites, titles and covers changed by hand', () => {
    const phone = device([book('p', 'a', { t: '新書名', a: '某人', own: true, ownCover: true, u: { ed: 50, cv: 51, fav: 52 } })])
    const pc = device([book('c', 'a', { fav: true, u: { fav: 40 } })])
    const after = sync(pc, phone)
    assert.deepEqual([after.books[0].t, after.books[0].a, after.books[0].own, after.books[0].fav], ['新書名', '某人', true, undefined])
    assert.equal(after.covers.length, 1)
    // undone on the phone
    const plain = device([book('p', 'a', { u: { ed: 60, cv: 61, fav: 52 } })])
    assert.equal(sync(after, plain).books[0].own, undefined)
})
test('a cleared book does not get its old place back', () => {
    const phone = device([book('p', 'a')], { states: { p: { cleared: 300 } } }), pc = device([book('c', 'a')], { states: { c: { at: 'y', f: 0.4, last: 200 } } })
    assert.equal(sync(pc, phone).states.c.last, undefined)
    assert.equal(sync(phone, pc).states.p.last, undefined)
})
test('nothing changes when both agree', () => {
    const one = device([book('p', 'a', { fav: true, u: { fav: 1 } })], { states: { p: { at: 'x', f: 0.1, last: 5 } } })
    const plan = planChanges(one, mergeAll([takeSnapshot(one, keyOf), takeSnapshot(one, keyOf)]), keyOf, () => 'x')
    assert.deepEqual([plan.books, plan.states, plan.covers], [[], {}, []])
})
test('a backup is put back on top of newer changes', () => {
    const then = device([book('p', 'a')], { states: { p: { at: 'x', f: 0.3, last: 5, marks: [{ at: '1', time: 4 }] } } })
    const now = device([book('p', 'a')], { states: { p: { at: 'z', f: 0.9, last: 50, gone: { 'marks:1': 40 } } } })
    const plan = planChanges(now, mergeAll([asNewest(takeSnapshot(then, keyOf), 100)]), keyOf, () => 'x')
    assert.equal(plan.states.p.f, 0.3)
    assert.equal(plan.states.p.marks.length, 1)
})
