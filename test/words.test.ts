import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRequest } from '../src/index.js'
import { fitted, planSheet, rowsOf } from '../src/sheet.js'
import { readWords, split } from '../src/words.js'

describe('the words of the command', () => {
  test('commas divide, but not in braces or quotes', () => {
    expect(split('front, {eyes: a, focus: b},"x,y"')).toEqual(['front', '{eyes: a, focus: b}', '"x,y"'])
  })
  test('every value with every other is a row', () => {
    const { request } = readWords(['{}', '--pose', 'sit,stand', '--mood', 'smile', '--shape', 'jaw_drop=0.5,x'])
    expect(request.rows).toEqual([
      { pose: 'sit', mood: 'smile', shapes: { jaw_drop: 0.5, x: 1 } },
      { pose: 'stand', mood: 'smile', shapes: { jaw_drop: 0.5, x: 1 } },
    ])
  })
  test('several people who move have their seconds side by side', () => {
    const { request } = readWords(['a.yaml', 'b.yaml', '--order', 'go: {to: [0, 0, 3]}', '--at', '0,1'])
    expect(request.across).toBe(true)
    expect(request.wrap).toBe(2)
    expect(request.rows).toEqual([0, 1].map((at) => ({ at, orders: [{ go: { to: [0, 0, 3] } }] })))
  })
  test('say what to write instead', () => {
    expect(() => readWords(['{}', '--size', 'big'])).toThrow('like 800x600')
    expect(() => readWords(['{}', '--veiw', 'a'])).toThrow('--help')
    expect(() => readWords(['{}', '--row', '[1, 2]'])).toThrow('--row takes an object')
    expect(() => readWords(['{}', '--row', '\nnull'])).toThrow('--row takes an object')
    for (const bare of ['null', 'sit', '3', 'seed:2', 'pose: sit, tired'])
      expect(() => readWords(['{}', '--row', bare])).toThrow('--row takes an object')
    const rows = ['seed: 2, village: null', '{seed: 2, village: }', 'seed: 2, village:']
    expect(readWords(['{}', ...rows.flatMap((row) => ['--row', row])]).request.rows).toEqual(
      rows.map(() => ({ seed: 2, village: null })),
    )
  })
})

describe('a request', () => {
  const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
  writeFileSync(join(folder, 'villa.json'), '{"floors": []}')
  writeFileSync(join(folder, 'plain.yaml'), 'a: 1')

  test('knows the kind by the name or by what is in it', () => {
    expect(readRequest({ what: 'villa.json' }, folder)).toMatchObject({ kind: 'house', name: 'villa', folder })
    expect(readRequest({ what: '{body: {build: man}}' }, folder)).toMatchObject({ kind: 'person', folder })
    expect(() => readRequest({ what: 'plain.yaml' }, folder)).toThrow(
      'name the kind (house, scenery, person, svg, piece, formmotion, page)',
    )
    expect(readRequest({ what: 'plain.yaml', kind: 'person' }, folder).kind).toBe('person')
    // The program of a piece is text for the page, and never code that is run as one.
    const text = 'export default () => ({ parts: [] })\n'
    writeFileSync(join(folder, 'chair.prop.ts'), text)
    const input = { name: 'chair.prop.ts', text }
    expect(readRequest({ what: 'chair.prop.ts' }, folder)).toMatchObject({ kind: 'piece', name: 'chair', input })
    expect(readRequest({ what: text, kind: 'piece' }, folder)).toMatchObject({ kind: 'piece', input: { text } })
  })
  test('says what is wrong with it', () => {
    expect(() => readRequest({ what: 'no.yaml' }, folder)).toThrow('There is no file')
    expect(() => readRequest({ what: ['villa.json', 'villa.json'] }, folder)).toThrow('One house at a time')
    expect(() => readRequest({ what: 'villa.json', kind: 'castle' }, folder)).toThrow('There is no kind "castle"')
    expect(() => readRequest({ what: 'villa.json', width: 1 }, folder)).toThrow('width is a number from 16')
    expect(() => readRequest({ what: 'villa.json', veiws: [] } as never, folder)).toThrow('There is no field "veiws"')
    expect(() => readRequest({ what: '{a: [}' }, folder)).toThrow("can't be read as YAML or JSON")
    for (const size of [
      [Infinity, 1080],
      [0.1, 0.1],
      [10_000, 10_000],
    ])
      expect(() => readRequest({ what: 'villa.json', film: { size, shots: [[{ focus: 'house' }]] } }, folder)).toThrow(
        '16 to 8192',
      )
    expect(
      readRequest(
        { what: 'villa.json', film: { size: [8192, 16], shots: [[{ focus: 'house' }]] }, rows: [{ at: 0 }] },
        folder,
      ),
    ).toMatchObject({ width: 1024, height: 16 })
  })
})

describe('the sheet', () => {
  const plan = (views: string[], rows: object[], more = {}) =>
    planSheet({ views: views.map((view) => ({ view })), rows: rowsOf([{}], rows as never), ...SIZE, ...more })
  const SIZE = { width: 1000, height: 500, across: false }

  test('one picture has no label under it', () => {
    expect(plan(['front'], [{}])).toMatchObject({ width: 1000, height: 500, line: 0 })
  })
  test('a single row goes on in the next line', () => {
    const { width, height, cells } = plan(['a', 'b', 'c'], [{}])
    expect([width, height]).toEqual([2000, 1044])
    expect(cells.map(({ label, x, y }) => [label, x, y])).toEqual([
      ['a', 0, 0],
      ['b', 1000, 0],
      ['c', 0, 522],
    ])
  })
  test('wrap: so many side by side, of the rows with across, of the views when there is one row', () => {
    const places = (views: string[], rows: object[], more: object) =>
      plan(views, rows, { ...more, labels: false }).cells.map(({ x, y }) => [x / 1000, y / 500])
    const zigzag = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]
    const four = [1, 2, 3, 4].map((at) => ({ at }))
    expect(places(['a', 'b', 'c', 'd'], [{}], { across: true, wrap: 2 })).toEqual(zigzag)
    expect(places(['a', 'b', 'c', 'd'], [{}], { wrap: 2 })).toEqual(zigzag)
    expect(places(['a'], four, { across: true, wrap: 2 })).toEqual(zigzag)
    // Each row's views stay below each other, and so do those of a single one that says nothing of a wrap.
    expect(places(['a', 'b'], four.slice(2), { across: true, wrap: 2 })).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ])
    expect(places(['a', 'b'], [{}], { across: true })).toEqual([
      [0, 0],
      [0, 1],
    ])
  })
  test('rows say what differs in them', () => {
    const { cells } = plan(
      ['a', 'b'],
      [
        { pose: 'sit', mood: 'calm' },
        { pose: 'stand', mood: 'calm' },
      ],
    )
    expect(cells.map(({ label }) => label)).toEqual(['sit · a', 'sit · b', 'stand · a', 'stand · b'])
  })
  test('one that no canvas holds is refused', () => {
    expect(() =>
      plan(
        ['a'],
        Array.from({ length: 40 }, (_, at) => ({ at })),
      ),
    ).toThrow('ask for fewer')
    expect(() => planSheet({ views: [{ view: 'a' }], rows: [], ...SIZE })).toThrow('nothing to draw')
    expect(fitted({ width: 1024, height: 768, free: ['width', 'height'] }, { width: 100, height: Infinity })).toEqual({
      width: 1024,
      height: 768,
    })
    expect(fitted({ width: 1024, height: 768, free: ['width', 'height'] }, { width: 0, height: 100 })).toEqual({
      width: 1024,
      height: 768,
    })
  })
})
