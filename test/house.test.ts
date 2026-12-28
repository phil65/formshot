import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
