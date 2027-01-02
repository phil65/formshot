import { expect, test } from 'bun:test'
import { anna, sizeOf, studioOf } from './studio.js'

const draw = studioOf()

test('people: a row for each, in poses, with faces, and what they do', async () => {
  const { png, facts } = await draw({
    what: [anna, '{body: {build: man}}'],
    views: ['front', 'face'],
    rows: [{ pose: 'sit' }, { mood: 'smile', shading: 'flat' }],
    options: { body: 'coarse' },
  })
  expect(sizeOf(png)).toEqual([320, 4 * 142])
  expect(facts.libs.formfolk).toMatch(/^\d+\.\d+\.\d+$/)
  expect(facts.pictures.map(({ label }) => label)).toEqual([
    ...['Anna · sit · front', 'Anna · sit · face', 'Anna · smile · flat · front', 'Anna · smile · flat · face'],
    ...['person 2 · sit · front', 'person 2 · sit · face'],
    ...['person 2 · smile · flat · front', 'person 2 · smile · flat · face'],
  ])
})

test('orders: where they are at a second', async () => {
  const orders = [{ go: { to: [0, 0, 3] } }]
  const { facts } = await draw({ what: anna, options: { body: 'coarse' }, rows: [0, 1].map((at) => ({ orders, at })) })
  expect(facts.pictures.map(({ label }) => label)).toEqual(['at 0', 'at 1'])
  expect(facts.pictures[0]!.says[0]).toContain('Anna')
})

test('the same picture whatever was drawn before', async () => {
  const request = { what: anna, options: { body: 'coarse' } }
  const first = await draw({ ...request, views: ['face'] })
  await draw({ ...request, views: ['above'], rows: [{ pose: 'squat', mood: 'laugh' }] })
  const again = await draw({ ...request, views: ['face'] })
  expect(again.facts.kept).toBe(true)
  expect(Buffer.from(again.png).equals(Buffer.from(first.png))).toBe(true)
})

test('says what there is instead', async () => {
  await expect(draw({ what: '{body: {hieght: 2}}' })).rejects.toThrow('did you mean "height"')
  await expect(draw({ what: anna, views: ['nose'] })).rejects.toThrow('There is no view "nose". There are: front')
  await expect(draw({ what: anna, rows: [{ pose: 'fly' }] })).rejects.toThrow('There is no pose "fly"')
  await expect(draw({ what: anna, options: { body: 'tiny' } })).rejects.toThrow('There are: fine, coarse')
  await expect(draw({ what: '[]', kind: 'person' })).rejects.toThrow('at least one person')
})
