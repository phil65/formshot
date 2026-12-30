/** A piece of furniture by itself, drawn from the file of its program. */
import { expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Studio } from '../src/index.js'
import { ROOT } from '../src/root.js'
import { studioOf } from './studio.js'

const draw = studioOf()
const root = mkdtempSync(join(tmpdir(), 'formshot-'))
const folder = join(root, 'pieces')
mkdirSync(folder)

function file(name: string, text: string): string {
  const path = join(folder, name)
  writeFileSync(path, text)
  return path
}

/** A red block: as wide as it is told, half a metre deep and high. */
const block = file(
  'block.prop.ts',
  `import type { Dice, OptionsOf, Where } from 'formhouse/piece'
export const options = {
  width: { type: 'number', minimum: 1, maximum: 2, multipleOf: 0.1, default: 1, description: 'With its arms' },
  wood: { type: 'string', format: 'color', default: '#ff0000' },
  legs: { type: 'string', enum: ['none', 'four'], default: 'none' },
  pad: { type: 'boolean', default: false },
} as const
export default function block(_: Where, dice: Dice, set: OptionsOf<typeof options>) {
  const high = dice.pick('high', [0.5, 0.5])
  return { name: 'Block', parts: [part('block', { shape: 'box', size: [set.width, 0.5, high], at: [0, 0, 0], surface: set.wood })] }
}`,
)

/** Where a picture is red: its columns and rows, in pixels. */
const redness = join(root, 'redness.ts')
writeFileSync(
  redness,
  `export async function build(png) {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png.png
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width; canvas.height = image.height
    const pen = canvas.getContext('2d')
    pen.drawImage(image, 0, 0)
    const { data } = pen.getImageData(0, 0, canvas.width, canvas.height)
    const [columns, rows] = [new Set(), new Set()]
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 60 && data[i] > 3 * data[i + 1]) { const p = i / 4; columns.add(p % canvas.width); rows.add(Math.floor(p / canvas.width)) }
    return { says: [String(columns.size), String(rows.size)], look: () => ({ picture: canvas }) }
  }`,
)
async function red(png: Uint8Array): Promise<[columns: number, rows: number]> {
  const what = { png: Buffer.from(png).toString('base64') }
  const { facts } = await draw({ kind: redness, what, labels: false })
  return facts.scene.map(Number) as [number, number]
}

test('without views it is a sheet from the front, the right and between, with its size and options', async () => {
  const { facts } = await draw({ what: block })
  expect(facts).toMatchObject({ kind: 'piece', name: 'block', width: 480, console: [], warnings: [] })
  expect(facts.pictures.map(({ label }) => label)).toEqual(['front', 'right', 'three-quarter'])
  expect(facts.scene).toEqual([
    'Block: 1 m wide, 0.5 m deep, 0.5 m high; 1 part',
    'options: width 1 to 2 by 0.1 (1), wood a color (#ff0000), legs none or four (none), pad true or false (false)',
  ])
  // A view in the rows is one, too.
  const one = await draw({ what: block, rows: [{ view: 'above' }] })
  expect(one.facts.pictures.map(({ look }) => look)).toEqual([{ view: 'above' }])
  expect(one.facts.kept).toBe(true)
  // Another browser, which has never seen it.
  const other = new Studio()
  try {
    const fresh = await draw({ what: block, views: ['above'] }, other)
    expect(Buffer.from(fresh.png).equals(Buffer.from(one.png))).toBe(true)
  } finally {
    await other.close()
  }
  // Nobody asked for a size: a low one is lower.
  expect((await draw({ what: block, views: ['front'], width: undefined, height: undefined })).facts).toMatchObject({
    ...{ width: 480, height: 312 },
  })
})

test('from straight on proportions are right, and all of a sheet have one scale', async () => {
  const [wide, high] = await red((await draw({ what: block, views: ['front'] })).png)
  expect(wide / high).toBeCloseTo(2, 1)
  // Its front at both ends of an option, below each other: as many rows of pixels, and one twice as wide.
  const rows = [{ options: { width: 1 } }, { options: { width: 2 } }]
  const both = await draw({ what: block, views: ['front'], rows, width: 480, height: 200 })
  expect(both.facts.pictures.map(({ label }) => label)).toEqual(['{width:1}', '{width:2}'])
  expect(both.facts.pictures.map(({ says }) => says)).toEqual([[], ['2 m wide, 0.5 m deep, 0.5 m high; 1 part']])
  const [widest, twice] = await red(both.png)
  expect(widest / (twice / 2)).toBeCloseTo(4, 1)
})

test('a row has its options, its seed, its look and no colour', async () => {
  const looks = [{ look: { wood: '#0000ff' } }, { look: 'blue.look.json' }, { grey: true }]
  file('blue.look.json', '{"values": {"wood": "#0000ff"}}')
  for (const row of looks)
    expect(await red((await draw({ what: block, views: ['front'], rows: [row] })).png)).toEqual([0, 0])
  // What is said for all of it counts where a row says nothing else.
  const { facts } = await draw({
    what: block,
    options: { width: 1.5 },
    views: ['front'],
    rows: [{ seed: 1 }, { seed: 2 }],
  })
  expect(facts.scene[0]).toStartWith('Block: 1.5 m wide')
  expect(facts.pictures.map(({ label }) => label)).toEqual(['seed 1', 'seed 2'])
})

test('its doors and drawers open, and the facts name them', async () => {
  const chest = file(
    'chest.prop.ts',
    `export default () => ({ name: 'Chest', parts: [
  part('body', { shape: 'box', size: [1, 0.4, 0.5], surface: '#ffffff' }),
  part('drawer', { shape: 'box', size: [0.9, 0.02, 0.2], at: [0, -0.21, 0.2], surface: '#ff0000', joint: { name: 'drawer', by: [0, -0.3, 0] } }),
  part('lid', { shape: 'box', size: [1, 0.4, 0.02], at: [0, 0, 0.5], surface: '#ffffff', joint: { name: 'lid', at: [0, 0.2, 0.5], axis: 'x', turn: -90 } }),
] })`,
  )
  const { facts } = await draw({ what: chest, views: ['right'] })
  expect(facts.scene).toContain('opens: drawer, lid')
  const drawn = async (open: unknown) => {
    const row = open === undefined ? {} : { open: open as boolean }
    const { png } = await draw({ what: chest, views: ['right'], rows: [row], labels: false })
    return Buffer.from(png).toString('base64')
  }
  const [none, shut, half, wide, ...same] = await Promise.all(
    [undefined, { drawer: 0 }, { drawer: 0.5 }, true, 1, ['drawer', 'lid'], { lid: 1, drawer: 1 }].map(drawn),
  )
  expect(shut).toBe(none!)
  expect(new Set([shut, half, wide]).size).toBe(3)
  expect(same).toEqual([wide!, wide!, wide!])
  const wrong = (open: unknown, what = chest) => expect(draw({ what, rows: [{ open: open as boolean }] })).rejects
  await wrong(['door']).toThrow('"door" is nothing that opens on the piece: drawer, lid.')
  await wrong(2).toThrow('open is true, how far from 0 to 1')
  await wrong(true, block).toThrow('Nothing on the piece opens')
})

test('says what is wrong with a row, a view or the file, with the line', async () => {
  const wrong = (request: object) => expect(draw({ what: block, ...request })).rejects
  await wrong({ rows: [{ options: { widht: 2 } }] }).toThrow('did you mean "width"')
  await wrong({ rows: [{ options: 2 }] }).toThrow('options are like {width: 1.2}')
  await wrong({ rows: [{ look: 'red.look.json' }] }).toThrow('There is no file "red.look.json"')
  await wrong({ views: ['sofa'] }).toThrow('"sofa" is no view of a piece: front, back')
  await wrong({ views: [{ view: 'front', from: 'east' }] }).toThrow('has no "from"')
  const broken = file(
    'broken.prop.ts',
    `export default function () {\n  return { parts: [part('leg', { shape: 'bix' })] }\n}`,
  )
  await wrong({ what: broken }).toThrow(/has errors and is not drawn:\n- line 2: /)
  const floating = file(
    'floating.prop.ts',
    `export default () => ({ parts: [part('top', { shape: 'box', size: [1, 1, 0.1], at: [0, 0, 0.5], surface: 'wood' })] })`,
  )
  expect((await draw({ what: floating, views: ['front'] })).facts.warnings.join()).toContain('floats 50 cm')
})

test('what it puts on itself is read from its folder, or from the root', async () => {
  writeFileSync(
    join(root, 'cup.prop.ts'),
    `export default () => ({ parts: [part('cup', { shape: 'cylinder', size: [0.1, 0.1, 0.1], surface: 'wood' })] })`,
  )
  const what = file(
    'tray.prop.ts',
    `export default () => ({ parts: [part('tray', { shape: 'box', size: [0.5, 0.4, 0.02], surface: 'wood' }), put('cup', { from: '../cup.prop.ts', at: [0, 0, 0.02] })] })`,
  )
  await expect(draw({ what })).rejects.toThrow(/line 1: .*outside .*--root FOLDER/)
  const { facts } = await draw({ what, root, views: ['front'] })
  expect(facts.scene).toContain('on it: ../cup.prop.ts')
  expect(facts.scene[0]).toContain('2 parts')
})

test('a workspace calls its folder by a name of its own', async () => {
  writeFileSync(join(root, 'red.look.json'), JSON.stringify({ values: { wood: '#ff0000' } }))
  const rows = [{ look: '/files/red.look.json' }]
  await expect(draw({ what: block, root, rows })).rejects.toThrow(/outside|no file/)
  expect((await draw({ what: block, root, rootAs: '/files/', rows })).facts.warnings).toEqual([])
  const out = [{ look: '/files/../../red.look.json' }]
  await expect(draw({ what: block, root, rootAs: '/files', rows: out })).rejects.toThrow(/outside|no file/)
})

test('the formhouse of a project draws it, and one that is too old says so', async () => {
  const project = join(root, 'project')
  const theirs = join(project, 'node_modules/formhouse')
  cpSync(join(ROOT, 'node_modules/formhouse'), theirs, { recursive: true, dereference: true })
  symlinkSync(join(ROOT, 'node_modules/psychoscript'), join(project, 'node_modules/psychoscript'))
  const text = await Bun.file(join(theirs, 'package.json')).json()
  writeFileSync(join(theirs, 'package.json'), JSON.stringify({ ...text, version: '0.28.99' }))
  const { facts } = await draw({ what: block, lib: project, views: ['front'] })
  expect(facts.libs.formhouse).toStartWith('0.28.99 (')
  writeFileSync(join(theirs, 'dist/index.js'), 'export const checkHouse = () => []')
  await expect(draw({ what: block, lib: project })).rejects.toThrow('needs formhouse 0.11 or newer')
})
