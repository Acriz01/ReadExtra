import test from 'node:test'
import assert from 'node:assert/strict'
import { beachLight } from '../../app/src/ui/daylight.js'

test('beach follows local time at all five transitions, including across midnight', () => {
    const hours = Array.from({ length: 24 }, (_, hour) => beachLight(hour))
    assert.deepEqual(hours, [
        ...Array(5).fill('midnight'), ...Array(4).fill('sunrise'), ...Array(8).fill('beach'),
        'sunset', 'sunset', 'evening', 'evening', 'evening', 'midnight', 'midnight',
    ])
})
