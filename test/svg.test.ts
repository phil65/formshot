import { expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRequest, type Request } from '../src/index.js'
import { PageFiles } from '../src/page-files.js'
import { readWords } from '../src/words.js'
import { inside } from './inside.js'
import { sizeOf, studioOf } from './studio.js'

const draw = studioOf()
/** In its own size: the tests' usual one is left out. */
const own = (request: Request) => draw({ width: undefined, height: undefined, ...request })
const PULSE = join(import.meta.dir, 'files/pulse.svg')
const SQUARE = join(import.meta.dir, 'files/square.html')
const svg = (inner: string, more = 'width="40" height="40"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${more}>${inner}</svg>`

/** The colours at some points of a picture. */
async function colours(png: Uint8Array, ...points: [x: number, y: number][]): Promise<string[]> {
  const kind = join(folder, 'colours.ts')
  const { facts } = await draw({
    ...{ kind, what: { png: Buffer.from(png).toString('base64'), points }, labels: false },
  })
  return facts.scene
}
const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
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

const RED = '255,0,0'
const BLUE = '0,0,255'
const WHITE = '255,255,255'

test('an SVG that moves: each second is its own picture, whatever was drawn before', async () => {
  const at = (seconds: number[]) => own({ what: PULSE, rows: seconds.map((one) => ({ at: one })), labels: false })
  const { png, facts } = await at([1])
  expect(facts).toMatchObject({ kind: 'svg', name: 'pulse', width: 160, height: 80, libs: {} })
  expect(facts.scene).toEqual([
    '160 x 80, moves until 1.5 s once, and in rounds, the longest of 2 s; all of them begin anew together every 6 s: a video of so long repeats without a jump',
    'title: A dot on its way',
    'texts: Dot & bar',
  ])
  // Half of the bar; what <use> repeats is at its brightest in both places; .Bar is not .bar.
  const [bar, rest, other, ...lamps] = await colours(png, [40, 65], [120, 65], [80, 74], [20, 20], [140, 20])
  expect([bar, rest, other]).toEqual(['46,139,87', '238,238,238', '255,215,0'])
  expect(lamps).toEqual(['220,20,60', '220,20,60'])

  const later = await at([1.4])
  expect(Buffer.from(later.png).equals(Buffer.from(png))).toBe(false)
  await at([0, 7.25, 0.3])
  const again = await at([1])
  expect(again.facts.kept).toBe(true)
  expect(Buffer.from(again.png).equals(Buffer.from(png))).toBe(true)
  // Not from the scene that is kept.
  const fresh = await own({ what: PULSE, rows: [{ at: 1 }], labels: false, options: { fresh: true } })
  expect(fresh.facts.kept).toBe(false)
  expect(Buffer.from(fresh.png).equals(Buffer.from(png))).toBe(true)
})

test('without a second it is shown where what builds itself up is done, and one that only goes round at second 0', async () => {
  const { png, facts } = await own({ what: PULSE, labels: false })
  expect(facts.pictures[0]!.says).toEqual([
    'second 1.5, where what moves once has come to rest; another one with at (--at 1.5, rows: [{at: 1.5}])',
  ])
  // The whole bar, as at second 1.5 and not as at second 0, where there is none.
  expect(await colours(png, [40, 65], [150, 65])).toEqual(['46,139,87', '46,139,87'])
  const rounds = svg(
    '<rect width="40" height="40"><animate attributeName="x" dur="2s" repeatCount="indefinite" values="0;9;0"/></rect>',
  )
  const round = await own({ what: rounds, labels: false })
  expect(round.facts.pictures[0]!.says[0]).toStartWith('second 0; another one')
})

test('its clip: one round when nobody says how long, and longer when somebody does', async () => {
  const { video, png, facts } = await own({ what: PULSE, clip: { fps: 4, format: 'webm' } })
  expect(facts.clip).toMatchObject({ from: 0, to: 2, frames: 8, width: 160, height: 80 })
  expect(sizeOf(png)).toEqual([640, 204])
  const { frames } = await inside(video!)
  expect(new Set(frames.map(({ bytes }) => bytes)).size).toBe(8)
  const long = await own({ what: PULSE, clip: { from: 5, to: 6, fps: 2, format: 'webm' } })
  expect(long.facts.clip).toMatchObject({ from: 5, to: 6, frames: 2 })
  expect(long.facts.notes).toEqual([])
})

test('a clip of formmotion has its own size, seconds and frames, and ends when it is over', async () => {
  const { video, facts } = await own({ what: SQUARE, clip: { format: 'webm' } })
  expect(facts).toMatchObject({ kind: 'svg', name: 'square' })
  expect(facts.clip).toMatchObject({ from: 0, to: 1, fps: 8, frames: 8, width: 120, height: 60 })
  expect(facts.scene).toEqual(['a clip made by formmotion: 120 x 60, 1 s, 8 frames a second'])
  expect(new Set((await inside(video!)).frames.map(({ bytes }) => bytes)).size).toBe(8)
  const part = await own({ what: SQUARE, clip: { from: 0.5, to: 9, format: 'webm' } })
  expect(part.facts.clip).toMatchObject({ from: 0.5, to: 1, frames: 4 })
  expect(part.facts.notes.join()).toContain('It is over at 1.00 s')
  // The page's own black shows where a frame is clear.
  const { png } = await own({ what: SQUARE, rows: [{ at: 0.5 }] })
  expect(await colours(png, [60, 30], [10, 30])).toEqual(['255,215,0', '0,0,0'])
  const { pictures } = (await own({ what: SQUARE, rows: [{ at: 3 }] })).facts
  expect(pictures[0]!.missing.join()).toContain('it is over at 1 s')
})

test('a still one is a picture of its size, or of the one that is asked for', async () => {
  const what = svg('<rect width="20" height="20" fill="red"/>', 'viewBox="0 0 40 20"')
  const { png, facts } = await own({ what })
  expect([sizeOf(png), facts.scene]).toEqual([[40, 20], ['40 x 20, nothing in it moves']])
  expect(await colours(png, [10, 10], [30, 10])).toEqual([RED, WHITE])
  const wide = await own({ what, width: 200, background: 'blue' })
  expect(sizeOf(wide.png)).toEqual([200, 100])
  expect(await colours(wide.png, [95, 50], [105, 50])).toEqual([RED, '0,0,255'])
  await expect(own({ what, clip: { to: 1 } })).rejects.toThrow('Nothing moves in svg')
  await expect(own({ what, views: ['front'] })).rejects.toThrow('has no view "front"')
  // Far too long: as large as a side may be.
  expect(sizeOf((await own({ what: svg('', 'viewBox="0 0 20000 1000"') })).png)).toEqual([8192, 410])
})

test('no program in it runs, and it loads nothing but files of its folder', async () => {
  const inner = join(folder, 'inner')
  mkdirSync(inner)
  writeFileSync(join(folder, 'secret.svg'), svg('<rect width="40" height="40" fill="red"/>'))
  writeFileSync(join(inner, 'mine.svg'), svg('<rect width="40" height="40" fill="lime"/>'))
  const paint = `document.querySelector('#a').setAttribute('fill', 'red')`
  const what = join(inner, 'bad.svg')
  writeFileSync(
    what,
    svg(
      `<rect id="a" width="10" height="10" fill="lime"/>
      <script>${paint}; parent.document.title = 'mine'</script>
      <script href="data:text/javascript,${paint}"/>
      <rect width="1" height="1"><animate attributeName="x" dur="1s" onbegin="${paint}"/></rect>
      <image href="../secret.svg" x="10" width="10" height="10"/>
      <image href="https://example.com/a.png" x="10" width="10" height="10"/>
      <image href="mine.svg" x="20" width="10" height="10"/>
      <image href="/-/photograph?width=9&amp;height=9" x="30" width="10" height="10"/>
      <foreignObject y="20" width="40" height="20"><body xmlns="http://www.w3.org/1999/xhtml" onload="${paint}">
        <img src="x" onerror="${paint}"/><iframe srcdoc="&lt;script>parent.${paint}&lt;/script>"/></body></foreignObject>`,
      'width="40" height="40" onload="document.body.remove()"',
    ),
  )
  const { png, facts } = await own({ what, rows: [{ at: 0.5 }] })
  const LIME = '0,255,0'
  const [painted, others, mine] = await colours(png, [5, 5], [15, 5], [25, 5])
  expect([painted, mine]).toEqual([LIME, LIME])
  // Chrome has a sign of its own for a picture that isn't there.
  expect(others).not.toBe(RED)
  expect(facts.warnings.join()).toContain('none runs here')
  const refused = facts.console.filter((line) => line.startsWith('refused: ')).join('\n')
  expect(refused).toContain('"../secret.svg" is outside')
  expect(refused).toContain('https://example.com/a.png')
  expect(facts.warnings.join()).toContain('Not in it: the picture "../secret.svg"')
  const wider = await own({ what, root: folder })
  expect(wider.facts.warnings.join()).not.toContain('secret.svg')
})

test('a picture by the name a workspace has for its folder', async () => {
  const work = join(folder, 'work')
  mkdirSync(join(work, 'cards'), { recursive: true })
  writeFileSync(join(work, 'logo.svg'), svg('<rect width="40" height="40" fill="red"/>'))
  const what = join(work, 'cards/card.svg')
  writeFileSync(what, svg('<image href="/files/logo.svg" width="40" height="40"/>'))
  const { png } = await own({ what, root: work, rootAs: '/files' })
  expect(await colours(png, [20, 20])).toEqual([RED])
  expect(() => own({ what, root: work, rootAs: '/' })).toThrow('like "/files"')
})

test('the page of a clip is shut in: it reaches neither this page nor a file', async () => {
  const text = await Bun.file(SQUARE).text()
  const what = join(folder, 'bad.html')
  const tries = `const tried = []
    postMessage('mine', '*')
    globalThis.getComputedStyle = () => ({ backgroundColor: 'url(/-/photograph?width=9&height=9)' })
    try { tried.push(parent.document.title) } catch { tried.push('no parent') }
    fetch('http://localhost/bad.html').then(() => tried.push('fetched'), () => tried.push('no file'))
    globalThis.__draw = () => {
      document.getElementById('stage').innerHTML = '<svg xmlns="http://www.w3.org/2000/svg"><text>' + tried + '</text>'
        + '<script>1</' + 'script><rect width="9" height="9" onclick="1"/></svg>'
      if (tried.join() !== 'no parent,no file') throw new Error(tried.join())
    }`
  writeFileSync(what, text.replace('let start = performance.now()', tries).replace('__draw(0); else', '; else'))
  expect((await own({ what, rows: [{ at: 0 }] })).facts.console.join()).not.toMatch(/refused|TypeError|photograph/)
  writeFileSync(what, text.replace('stage.innerHTML = texts[frame]', 'throw new Error("no such luck")'))
  await expect(own({ what })).rejects.toThrow('bad.html did not draw second 0: no such luck')
  // Its own policy may be missing: formshot has one before it.
  writeFileSync(
    what,
    text.replace(/<meta http-equiv.*\n/, '').replace('let shown', 'new Image().src = "mine.png"; let shown'),
  )
  const { facts } = await own({ what })
  expect(facts.console.join()).not.toContain('refused')
})

test('what is broken is said and not drawn', async () => {
  const file = (name: string, text: string) => {
    writeFileSync(join(folder, name), text)
    return own({ what: join(folder, name) })
  }
  await expect(file('open.svg', svg('\n<g><rect></g>'))).rejects.toThrow(
    /open\.svg is broken, line 2, column \d+: .*rect/,
  )
  await expect(file('none.svg', '')).rejects.toThrow('none.svg is broken')
  await expect(file('plain.svg', '<svg viewBox="0 0 9 9"/>')).rejects.toThrow('write <svg xmlns=')
  await expect(file('other.svg', '<g/>')).rejects.toThrow('begins with <g>')
  await expect(file('flat.svg', svg('', 'width="0" height="9"'))).rejects.toThrow('has no size')
  await expect(file('zero-vb.svg', svg('', 'width="100" viewBox="0 0 0 100"'))).rejects.toThrow('has no size')
  await expect(file('page.html', '<!doctype html><p>Hello')).rejects.toThrow('only the one that formmotion makes')
  await expect(file('facts.html', '<html><meta name="formmotion-clip" content="{}">')).rejects.toThrow("can't be read")
  await expect(file('a.draw.yaml', 'shapes: []')).rejects.toThrow('`formmotion x.draw.yaml`')
})

test('a file of formmotion is made by the one in the folder that is named, with the kinds beside it', async () => {
  const lib = join(folder, 'project')
  const fake = join(lib, 'node_modules/formmotion')
  mkdirSync(fake, { recursive: true })
  mkdirSync(join(folder, 'kinds'))
  writeFileSync(join(folder, 'kinds/mine.kind.ts'), '<rect width="40" height="40" fill="red"/>')
  writeFileSync(join(folder, 'b.draw.yaml'), 'kind: mine')
  writeFileSync(join(fake, 'package.json'), '{"name": "formmotion", "version": "0.1.2", "main": "./index.js"}')
  writeFileSync(
    join(fake, 'index.js'),
    `export const drawingOf = async ({ text }, { kind }) => {
      const found = kind(text.split(': ')[1])
      if (!found) throw Object.assign(new Error('there is no such kind'), { line: 3 })
      return found
    }
    export const compile = (inner) => ({ svg: \`${svg('${inner}')}\`, errors: [], warnings: ['a little tight'] })
    export const [clipProgram, framesOf, pageOf] = []`,
  )
  const { png, facts } = await own({ what: join(folder, 'b.draw.yaml'), lib })
  expect(facts).toMatchObject({ kind: 'formmotion', name: 'b', width: 40, warnings: ['a little tight'] })
  expect(facts.libs.formmotion).toStartWith('0.1.2 (')
  expect(await colours(png, [20, 20])).toEqual([RED])
  writeFileSync(join(folder, 'c.draw.yaml'), 'kind: other')
  await expect(own({ what: join(folder, 'c.draw.yaml'), lib })).rejects.toThrow('c.draw.yaml:3: there is no such kind')
})

test('how long it goes on is only said when that is known', async () => {
  const says = async (inner: string) => (await own({ what: svg(inner) })).facts.scene[0]!
  const animate = (more: string) =>
    `<rect width="9" height="9"><animate id="a" attributeName="x" to="9" ${more}/></rect>`
  expect(await says(animate('dur="0:02" begin="500ms"'))).toBe('40 x 40, moves once, until 2.5 s, and stays')
  expect(await says(animate('dur="2s" begin="-1s" repeatCount="indefinite"'))).toBe(
    '40 x 40, moves in rounds, the longest of 2 s',
  )
  expect(await says(animate('dur="1s" repeatCount="indefinite" repeatDur="5s"'))).toContain('moves once, until 5 s')
  expect(await says(animate('dur="1s" repeatCount=" indefinite "'))).toContain('moves in rounds')
  const chained =
    animate('dur="1s"') + '<circle r="9"><animate attributeName="r" to="1" dur="1s" begin="a.end"/></circle>'
  expect(await says(chained)).toContain('for how long is not known')
  await expect(own({ what: svg(chained), clip: { fps: 4 } })).rejects.toThrow('needs the second it goes to')
})

test('time stands still however it is written, and what is named is waited for', async () => {
  const beside = join(folder, 'beside')
  mkdirSync(join(beside, '~'), { recursive: true })
  writeFileSync(
    join(beside, 'move.css'),
    '@keyframes go { to { transform: translateX(20px) } } .go { animation: go 1s linear }',
  )
  writeFileSync(join(beside, '~/red.svg'), svg('<rect width="40" height="40" fill="red"/>'))
  const file = async (name: string, inner: string, more: object = {}) => {
    writeFileSync(join(beside, name), svg(inner))
    return own({ what: join(beside, name), ...more })
  }
  const styled = '<style>@import url("move.css");</style><rect class="go" width="20" height="40" fill="red"/>'
  const moved = await file('import.svg', styled, { rows: [{ at: 0.5 }] })
  expect(moved.facts.scene[0]).toContain('moves once, until 1 s')
  expect(await colours(moved.png, [5, 5], [25, 5])).toEqual([WHITE, RED])

  const running = `<style>@keyframes go { to { transform: translateX(20px) } }</style>
    <rect style="animation: go 0.2s linear infinite; animation-play-state: running !important" width="20" height="40"/>`
  const first = await file('running.svg', running)
  await Bun.sleep(70)
  expect(Buffer.from((await file('running.svg', running)).png).equals(Buffer.from(first.png))).toBe(true)
  const paused = running.replace('running !important', 'paused')
  expect((await file('paused.svg', paused)).facts.scene[0]).toContain('nothing in it moves')

  const pattern = `<defs><pattern id="p" width="1" height="1"><image href="~/red.svg" width="40" height="40"/></pattern>
    <image href="~/red.svg"/></defs><rect width="40" height="40" fill="url(#p)"/><image src="none.png"/>
    <image href="${'../'.repeat(9)}red.svg"/>`
  const filled = await file('pattern.svg', pattern)
  expect(await colours(filled.png, [20, 20])).toEqual([RED])
  expect(filled.facts.console.join()).toContain('is outside')

  // Missing and cyclic CSS @import rules do not hang until timeout.
  const missingImport = await file(
    'missing-import.svg',
    '<style>@import url("no-such.css");</style><rect width="40" height="40" fill="red"/>',
  )
  expect(missingImport.facts.warnings.join()).toContain('the stylesheet "no-such.css"')
  writeFileSync(join(beside, 'cycle.css'), '@import url("cycle.css");')
  const cyclicImport = await file(
    'cycle-import.svg',
    '<style>@import url("cycle.css");</style><rect width="40" height="40" fill="red"/>',
  )
  expect(cyclicImport.facts.width).toBe(40)
  expect(cyclicImport.facts.warnings).toEqual([])
})

test('a stylesheet that is slow is waited for, and one that never comes is not', async () => {
  const beside = mkdtempSync(join(folder, 'slow-'))
  const write = (name: string, text: string) => (writeFileSync(join(beside, name), text), join(beside, name))
  write('red.css', 'rect { fill: red }')
  // Both ways lead to the same one.
  write('one.css', '@import "red.css";')
  write('two.css', '@import "red.css"; @import "one.css"; @import "two.css#x"; @import "none.css";')
  const rect = '<rect width="40" height="40" fill="blue"/>'
  const slow = write('slow.svg', svg(`<style>@import "one.css"; @import "two.css"; @import "";</style>${rect}`))
  const serve = PageFiles.prototype.serve
  const spy = spyOn(PageFiles.prototype, 'serve').mockImplementation(async function (this: PageFiles, context) {
    await serve.call(this, context)
    await context.route('**/red.css', async (route) => {
      await Bun.sleep(1500)
      await route.fallback()
    })
  })
  try {
    for (const kept of [false, true]) {
      const { png, facts } = await own({ what: slow })
      expect(await colours(png, [20, 20])).toEqual([RED])
      expect(facts.kept).toBe(kept)
      expect(facts.warnings.map((line) => line.split('.')[0])).toEqual(['Not in it: the stylesheet "none'])
    }
  } finally {
    spy.mockRestore()
  }
  const link = (more: string) => `<link xmlns="http://www.w3.org/1999/xhtml" rel="stylesheet" ${more}/>`
  const links = ['href="red.css" disabled=""', 'href=""', 'href="http://["', 'href="red.css" type="text/less"']
  const off = write('links.svg', svg(links.map(link).join('') + rect))
  expect(await colours((await own({ what: off, timeout: 30 })).png, [20, 20])).toEqual([BLUE])
  const on = write(
    'link.svg',
    svg(link('href="red.css" type="text/css; charset=utf-8"') + link('href="no.css"') + rect),
  )
  const { png, facts } = await own({ what: on, timeout: 30 })
  expect(await colours(png, [20, 20])).toEqual([RED])
  expect(facts.warnings.join()).toContain('the stylesheet "no.css"')
})

test('the words: a name that is a video asks for all of it', () => {
  const { request } = readWords([PULSE, '-o', 'pulse.mp4', '--fps', '12'])
  expect(request.clip).toEqual({ fps: 12, format: 'mp4' })
  expect(readRequest(request)).toMatchObject({
    kind: 'svg',
    name: 'pulse',
    clip: { from: 0 },
    free: ['width', 'height'],
  })
  expect(readRequest({ what: '<svg/>' })).toMatchObject({ kind: 'svg', name: 'svg', input: { text: '<svg/>' } })
})
