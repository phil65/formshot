/** A village or a city that formhouse grows, from its file. */
import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { styleText } from 'formhouse/scenery'
import { wantedOf } from '../pages/scenery-views.js'
import { Libs } from '../src/libs.js'
import { studioOf } from './studio.js'

const draw = studioOf()
const root = mkdtempSync(join(tmpdir(), 'formshot-'))
const hamlet = join(root, 'hamlet.scenery.yaml')
writeFileSync(
  hamlet,
  'style: fachwerk\nvillage: { houses: 4, ways: [Mill Lane, Church Way] }\ntrees: 5\noutside: none\n',
)

test('a map of each version, all grown and none built', async () => {
  const rows = [{ seed: 1 }, { seed: 2 }, { village: null, city: { avenues: 2, streets: 3, houses: 3, outskirts: 0 } }]
  const { facts, png } = await draw({ what: hamlet, views: ['map'], rows })
  expect(facts.kind).toBe('scenery')
  expect(facts.name).toBe('hamlet')
  // Many of them: only their numbers.
  expect(facts.pictures[0]!.says.join('\n')).not.toContain('Mill Lane (mill-lane)')
  const [first, second, city] = facts.pictures.map(({ says }) => says.join('; '))
  expect(first).toStartWith('4 plots; ')
  expect(first).not.toContain('built in')
  // Another version has other ways.
  expect(second).toStartWith('4 plots; ')
  expect(second!.split('; ')[1]).not.toBe(first!.split('; ')[1])
  expect(city).toMatch(/^\d+ plots; \d+ m of ways/)
  expect(city).toMatch(/^\d+ plots; \d+ m of ways/)
  expect(png.length).toBeGreaterThan(5000)
})

test('the place itself, from above and from within', async () => {
  const views = ['above', 'square', 'mill-lane', { eyes: [0, 0], focus: 'church-way', time: 'night' }]
  const { facts } = await draw({ what: hamlet, views })
  expect(facts.pictures[0]!.says.join('; ')).toMatch(/built in .* triangles in \d+ draw calls/)
  expect(facts.pictures[0]!.says.join('\n')).toContain('Mill Lane (mill-lane)')
  expect(facts.console).toEqual([])
})

test('a street may have the name of a view', () => {
  expect(wantedOf({ view: 'inside', focus: 'north' })).toMatchObject({ view: 'inside', focus: 'north' })
  expect(wantedOf({ view: 'north' })).toMatchObject({ view: 'above', from: 'north' })
})

test('something that stands outside, by itself', async () => {
  const what = { style: 'fachwerk', village: { houses: 3 }, trees: 0, outside: { square: 'fountain' } }
  const view = { focus: 'fountain', alone: true }
  const { facts } = await draw({ what, views: [view, { ...view, from: 'north' }] })
  expect(facts.pictures[0]!.says.join()).toContain('by itself')
  await expect(draw({ what, views: [{ focus: 'fontain', alone: true }] })).rejects.toThrow('did you mean fountain')
})

test('says what there is instead', async () => {
  await expect(draw({ what: hamlet, views: ['mil-lane'] })).rejects.toThrow('did you mean mill-lane')
  await expect(draw({ what: hamlet, rows: [{ sed: 3 }] })).rejects.toThrow('no field is called "sed"')
  await expect(draw({ what: hamlet, views: [{ time: 'noon' }] })).rejects.toThrow('day, evening, night')
  await expect(draw({ what: hamlet, views: [{ focus: [1] }] })).rejects.toThrow('[east, north]')
  expect(() => wantedOf({ view: 'map', wide: Infinity })).toThrow('metres above 0')
  writeFileSync(join(root, 'bad-before.json'), '{not json')
  await expect(draw({ what: hamlet, views: [{ view: 'layout', before: 'bad-before.json' }] })).rejects.toThrow(
    'not valid JSON',
  )
})

test('a sheet with more than 24 versions stays fast without cache thrashing', async () => {
  const small = { style: 'fachwerk', village: { houses: 2, ways: ['A'] }, trees: 0, outside: 'none' }
  const rows = Array.from({ length: 25 }, (_, i) => ({ seed: i + 1 }))
  const { facts } = await draw({ what: small, views: ['map'], rows, width: 100, height: 100, across: true, wrap: 5 })
  expect(facts.pictures).toHaveLength(25)
})

test('a large sheet grows each version once, and the last 24 stay for the next one', async () => {
  // Counts how often a place asks for its style, which it does once when it grows.
  const kind = join(root, 'counted.ts')
  writeFileSync(
    kind,
    `import { build as scenery } from ${JSON.stringify(join(import.meta.dir, '../pages/scenery.ts'))}
    export const build = async (input, host) => {
      const asked = []
      const file = (name) => (asked.push(name), host.file(name))
      const { look } = await scenery(input, { ...host, file })
      return {
        look: async (one, frame) => {
          const before = asked.length
          const { picture } = await look(one, frame)
          return { picture, says: [String(asked.slice(before).filter((name) => name === 'mine').length)] }
        },
      }
    }`,
  )
  writeFileSync(join(root, 'mine.style.ts'), (await styleText('timber'))!)
  const what = join(root, 'counted.json')
  const small = { style: 'mine', village: { houses: 1, ways: ['A'] }, trees: 0, outside: 'none' }
  writeFileSync(what, JSON.stringify(small))
  const grown = async (seeds: number[]) => {
    const rows = seeds.map((seed) => ({ seed, view: 'map' }))
    const { facts } = await draw({ kind, what, rows, width: 64, height: 64, across: true, wrap: 10 })
    return facts.pictures.reduce((sum, { says }) => sum + Number(says[0]), 0)
  }
  expect(await grown(Array.from({ length: 30 }, (_, i) => i + 1))).toBe(30)
  expect(await grown([1])).toBe(1)
  expect(await grown([8, 30])).toBe(0)
})

test('a checkout gives its sources, a package what it was built to', () => {
  const lib = (name: string, sources: boolean) => {
    const folder = join(root, name)
    mkdirSync(join(folder, 'dist', 'view'), { recursive: true })
    const exports = { './view': { types: './dist/view/index.d.ts', import: './dist/view/index.js' } }
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'formhouse', version: '9.0.0', exports }))
    writeFileSync(join(folder, 'dist', 'view', 'index.js'), '')
    if (!sources) return folder
    mkdirSync(join(folder, 'src', 'view'), { recursive: true })
    writeFileSync(join(folder, 'src', 'view', 'index.ts'), '')
    return folder
  }
  const found = (folder: string) => new Libs(folder, true).find('formhouse/view', join(folder, 'x.ts'))
  expect(found(lib('checkout', true))).toEndWith('src/view/index.ts')
  expect(found(lib('package', false))).toEndWith('dist/view/index.js')
})
