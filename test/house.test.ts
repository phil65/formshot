import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { packHouse } from 'formhouse'
import { Studio } from '../src/index.js'
import { house, sizeOf, studioOf } from './studio.js'

const draw = studioOf()

test('a house: a sheet with facts; a second look skips the build and is the same as a first one', async () => {
  const first = await draw({ what: house(), views: ['south-east', 'ground'] })
  expect(sizeOf(first.png)).toEqual([320, 142])
  const { facts } = first
  expect(facts.renderer).toContain('SwiftShader')
  expect(facts.libs.formhouse).toMatch(/^\d+\.\d+\.\d+$/)
  expect(facts.libs.three).toMatch(/^\d+\.\d+\.\d+$/)
  expect(facts.scene).toContain('things: table, chair, tree')
  expect(facts.pictures.map(({ label }) => label)).toEqual(['south-east', 'ground'])
  expect(facts.console).toEqual([])
  expect(facts.kept).toBe(false)
  expect(facts.seconds.build).toBeGreaterThan(0)

  const again = await draw({ what: house(), views: ['ground@above'] })
  expect(again.facts.kept).toBe(true)
  expect(again.facts.seconds).not.toContainKeys(['build', 'bundle', 'browser'])

  // Another browser, which has never seen it.
  const other = new Studio()
  try {
    const fresh = await draw({ what: house(), views: ['ground@above'] }, other)
    expect(fresh.facts.kept).toBe(false)
    expect(Buffer.from(fresh.png).equals(Buffer.from(again.png))).toBe(true)
  } finally {
    await other.close()
  }
})

test('says what is not in the picture', async () => {
  const { facts } = await draw({ what: house(), views: [{ view: 'outside', from: 'north', focus: 'chair' }] })
  expect(facts.pictures[0]!.missing[0]).toContain('"chair" is behind a wall')
})

test('a thing alone is seen from the front and from behind, or from the side that is asked for', async () => {
  const alone = { focus: 'chair', alone: true }
  const views = [alone, { ...alone, from: 'east' }, { ...alone, from: 'west' }, { view: 'chair@east', alone: true }]
  const { facts } = await draw({ what: house(), views })
  expect(facts.pictures.map(({ says }) => says.join())).toEqual([
    'alone, from the front and from behind',
    'alone, from the east',
    'alone, from the west',
    'alone, from the east',
  ])
  const one = async (view: object) => Buffer.from((await draw({ what: house(), views: [view as never] })).png)
  const [both, east, west, same] = [
    await one(views[0]!),
    await one(views[1]!),
    await one(views[2]!),
    await one(views[3]!),
  ]
  expect(east.equals(same)).toBe(true)
  expect(east.equals(west) || east.equals(both)).toBe(false)
  await expect(draw({ what: house(), views: [{ ...alone, from: 'above' }] })).rejects.toThrow('leave out alone')
})

test('says what is wrong with a view, or with the house', async () => {
  await expect(draw({ what: house(), views: ['chari'] })).rejects.toThrow('did you mean chair')
  await expect(draw({ what: house(), views: [{ form: 'south' }] })).rejects.toThrow('has no "form"')
  const broken = house()
  broken.floors[0]!.walls[0]!.thickness = 9
  await expect(draw({ what: broken })).rejects.toThrow('has errors and is not drawn')
})

test('reads the files it names, and builds again when one has changed', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
  const given = house()
  given.materials = { logo: { image: 'logo.svg', size: [1, 1] } }
  given.objects[0]!.surface = 'logo'
  const file = join(folder, 'garden.house.json')
  writeFileSync(file, JSON.stringify(given))
  const missing = await draw({ what: file })
  expect(missing.facts.warnings.join()).toContain('the file "logo.svg" is missing')
  writeFileSync(join(folder, 'logo.svg'), '<svg viewBox="0 0 1 1"><rect width="1" height="1" fill="red"/></svg>')
  const there = await draw({ what: file })
  expect(there.facts.kept).toBe(false)
  expect(there.facts.warnings.join()).not.toContain('logo.svg')
  expect((await draw({ what: file })).facts.kept).toBe(true)
})

test('a file outside its folder is named, and drawn with a root that has both', async () => {
  const root = mkdtempSync(join(tmpdir(), 'formshot-'))
  mkdirSync(join(root, 'houses'))
  writeFileSync(join(root, 'logo.svg'), '<svg viewBox="0 0 1 1"><rect width="1" height="1" fill="red"/></svg>')
  const given = house()
  given.materials = { logo: { image: '../logo.svg', size: [1, 1] } }
  given.objects[0]!.surface = 'logo'
  const what = join(root, 'houses/garden.house.json')
  writeFileSync(what, JSON.stringify(given))
  await expect(draw({ what })).rejects.toThrow(/"\.\.\/logo\.svg" is outside .*--root FOLDER/)
  expect((await draw({ what, root })).facts.warnings.join()).not.toContain('logo.svg')
})

test('a packed house has its pictures in it', async () => {
  const given = house()
  // One red pixel.
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
  const image = `data:image/png;base64,${pixel}`
  given.materials = { logo: { image, size: [1, 1] } }
  given.objects[0]!.surface = 'logo'
  const what = join(mkdtempSync(join(tmpdir(), 'formshot-')), 'garden.haus')
  writeFileSync(what, packHouse({ name: 'Garden', house: given, original: given }))
  const { facts } = await draw({ what })
  expect(facts.scene).toContain('things: table, chair, tree')
  expect(facts.warnings.join()).not.toContain('missing')
})
