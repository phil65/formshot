import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRequest, type Request } from '../src/index.js'
import { readWords } from '../src/words.js'
import { studioOf } from './studio.js'

const draw = studioOf()
/** In its own size: the tests' usual one is left out. */
const own = (request: Request) => draw({ width: undefined, height: undefined, labels: false, ...request })
const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
const svg = (inner: string, size = 'width="160" height="120"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${inner}</svg>`

/** A picture of an SVG, as a file to lay others over. */
async function drawing(name: string, what: string): Promise<string> {
  const path = join(folder, name)
  writeFileSync(path, (await own({ what })).png)
  return path
}

/** What is said about each picture, and the shares it names. */
async function over(what: string, drawn: string): Promise<{ says: string; shares: number[]; png: Uint8Array }> {
  const { png, facts } = await own({ what, over: drawn })
  const says = facts.pictures[0]!.says.join('\n')
  return { says, png, shares: [...says.matchAll(/([\d.]+) %/g)].map(([, share]) => Number(share)) }
}

/** The colours at some points of a picture. */
async function colours(png: Uint8Array, ...points: [x: number, y: number][]): Promise<string[]> {
  const kind = join(folder, 'colours.ts')
  const { facts } = await draw({ kind, what: { png: Buffer.from(png).toString('base64'), points }, labels: false })
  return facts.scene
}
writeFileSync(
  join(folder, 'colours.ts'),
  `export async function build({ png, points }) {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width; canvas.height = image.height
    const pen = canvas.getContext('2d')
    pen.drawImage(image, 0, 0)
    const says = points.map(([x, y]) => [...pen.getImageData(x, y, 1, 1).data.slice(0, 3)].join())
    return { says, look: () => ({ picture: canvas }) }
  }`,
)

const CIRCLE = svg('<circle cx="80" cy="60" r="40"/>')

test('a picture over a drawing: the figures come to one scale and place, and what differs has a colour', async () => {
  const circle = await drawing('circle.png', CIRCLE)
  // Half as large and somewhere else: the same figure.
  const same = await over(svg('<circle cx="50" cy="80" r="20"/>'), circle)
  expect(same.says).toStartWith('over circle.png, at 0.50 of its size: the figures agree in ')
  expect(same.shares[0]).toBeGreaterThan(95)
  // A square has corners that a circle of its height has not: a share of 1 - pi / 4.
  const square = await over(svg('<rect x="40" y="20" width="80" height="80"/>'), circle)
  expect(square.says).toContain('at 1.00 of its size')
  const [agree, drawn, pictured] = square.shares
  expect(agree).toBeGreaterThan(76)
  expect(agree).toBeLessThan(81)
  expect(drawn).toBeLessThan(1)
  expect(pictured).toBeGreaterThan(19)
  // Its corner is only in the picture, its middle in both, and beside it there is paper.
  expect(await colours(square.png, [44, 24], [80, 60], [10, 60])).toEqual(['255,0,0', '0,0,0', '255,255,255'])
  // What only the drawing has: a ring round a smaller square.
  const small = await over(svg('<rect x="60" y="20" width="40" height="80"/>'), circle)
  expect(await colours(small.png, [50, 60])).toEqual(['0,255,255'])
})

test('a part of a sheet is a drawing, and one without a figure lies there whole', async () => {
  const sheet = await drawing(
    'sheet.png',
    svg('<rect x="10" y="10" width="60" height="100"/><circle cx="120" cy="60" r="30"/>'),
  )
  const part = await over(CIRCLE, `${sheet}@80,0,160,120`)
  expect(part.says).toStartWith('over sheet.png, at 1.33 of its size')
  expect(part.shares[0]).toBeGreaterThan(95)
  await expect(over(CIRCLE, `${sheet}@80,0,200,120`)).rejects.toThrow(
    'sheet.png has 160 x 120 pixels: the part @80,0,200,120 goes beyond it',
  )
  // A drawing wider than the picture: its figure is the one found in all of it, also where the frame cuts it off.
  const wide = await drawing(
    'wide.png',
    svg('<rect x="50" y="20" width="200" height="80"/>', 'width="300" height="120"'),
  )
  const narrow = await over(svg('<rect x="60" y="20" width="40" height="80"/>'), wide)
  expect(narrow.shares[0]).toBeGreaterThan(22)
  expect(narrow.shares[0]).toBeLessThan(28)
  expect(narrow.shares[2]).toBeLessThan(1)
  // A background that gets darker downwards is a plain one, also beside where the drawing lies.
  const shaded = await drawing(
    'shaded.png',
    svg(
      '<linearGradient id="g" x2="0" y2="1"><stop stop-color="#f5f5f5"/><stop offset="1" stop-color="#c0c0c0"/></linearGradient><rect width="120" height="120" fill="url(#g)"/><circle cx="60" cy="60" r="30"/>',
      'width="120" height="120"',
    ),
  )
  const beside = await over(svg('<circle cx="150" cy="60" r="30"/>', 'width="300" height="120"'), shaded)
  expect(beside.shares[0]).toBeGreaterThan(95)
  const full = await drawing('full.png', svg('<rect width="160" height="120" fill="tomato"/>'))
  expect((await over(CIRCLE, full)).says).toStartWith(
    'over full.png: there is no figure before a plain background in full.png, so the whole drawing lies over',
  )
  // A sheet of several has read the drawing once.
  const wideBanner = await drawing(
    'banner.png',
    svg('<rect x="400" y="20" width="800" height="60"/>', 'width="1600" height="100"'),
  )
  const multi = await own({
    what: svg('<rect x="400" y="20" width="800" height="60"/>', 'width="1600" height="100"'),
    over: wideBanner,
    rows: [{ at: 0 }, { at: 0 }],
  })
  expect(multi.facts.pictures).toHaveLength(2)
  expect(multi.facts.pictures[0]!.says.join()).toContain('agree in 100.0 %')
  // A speck beside a small figure in a wide picture moves its box: the place is looked for to the pixel there, too.
  const bar = '<rect x="800" y="5" width="10" height="40"/>'
  const long = 'width="1600" height="50"'
  const speck = await drawing('speck.png', svg(`${bar}<rect x="815" y="20" width="1" height="1"/>`, long))
  expect((await over(svg(bar, long), speck)).shares[0]).toBeGreaterThan(99)
})

test('what can not be laid over a drawing says why', async () => {
  const circle = await drawing('circle.png', CIRCLE)
  const text = join(folder, 'note.txt')
  writeFileSync(text, 'no picture')
  const request = (more: Request) => () => readRequest({ what: CIRCLE, ...more })
  expect(request({ over: join(folder, 'none.png') })).toThrow('none.png to lay the picture over')
  expect(request({ over: text })).toThrow('note.txt is no PNG, JPEG, WebP or GIF')
  expect(request({ over: `${circle}@40,0,40,10` })).toThrow('The part @40,0,40,10 of circle.png is empty')
  expect(request({ over: circle, clip: { to: 1 } })).toThrow('A clip is not laid over a drawing')
  expect(readWords([CIRCLE, '--over', circle]).request.over).toBe(circle)
  const page = join(folder, 'plain.ts')
  writeFileSync(page, 'window.ready = true')
  await expect(draw({ what: page, over: circle })).rejects.toThrow("so it can't be laid over a drawing")
  // Bytes that begin like a PNG and are none.
  const broken = join(folder, 'broken.png')
  writeFileSync(broken, '\x89PNG and nothing more', 'latin1')
  await expect(over(CIRCLE, broken)).rejects.toThrow("broken.png can't be read as a picture")
})
