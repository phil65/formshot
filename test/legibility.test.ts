import { describe, expect, test } from 'bun:test'
import { distance, parts, rowsFor, score } from '../evals/legibility-text.js'

const rows = rowsFor(7)
const written = rows.map((row) => row.map(({ text }) => text).join(' '))
const sum = (answer: string, key: 'exact' | 'bare' | 'admitted') =>
  Object.values(score(rows, answer)).reduce((total, counts) => total + counts[key], 0)

describe('legibility', () => {
  test('the same seed gives the same text', () => expect(rowsFor(7)).toEqual(rows))
  test('distance', () =>
    expect([distance('', 'ab'), distance('Köln', 'Koln'), distance('abc', 'abc')]).toEqual([2, 1, 0]))
  test('all right', () => expect(sum(written.join('\n'), 'exact')).toBe(48))
  test('a row that was left out costs that row only', () => {
    const answer = written.toSpliced(3, 1).join('\n')
    expect([sum(answer, 'exact'), sum(answer, 'admitted')]).toEqual([44, 4])
  })
  test('without accents the words are still clear', () => {
    const answer = written.join('\n').normalize('NFD').replace(/\p{M}/gu, '')
    expect(sum(answer, 'exact')).toBeLessThan(40)
    expect(sum(answer, 'bare')).toBe(48)
  })
  test('the parts of an answer', () =>
    expect(parts('Here:\n## 1\na b\n## 3\nc', 3)).toEqual(['a b\n', undefined, 'c\n']))
})
