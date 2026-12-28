import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { house, sizeOf, studioOf } from './studio.js'

const draw = studioOf()

const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
function page(name: string, text: string): string {
  const path = join(folder, name)
  writeFileSync(path, text)
  return path
}

test('a page that sets window.ready is photographed; three comes from formshot, and nothing from the network', async () => {
  const what = page(
    'plain.ts',
    `import { REVISION } from 'three'
    document.body.style.background = 'tomato'
    console.log('three', REVISION)
    fetch('https://example.com/').catch(() => { window.ready = true })`,
  )
  const { png, facts } = await draw({ what })
  expect(sizeOf(png)).toEqual([160, 120])
  expect(facts.console.join('\n')).toContain('log: three')
  expect(facts.console.join('\n')).toContain('refused: https://example.com/')
  expect(facts.libs.three).toBeDefined()
  await expect(draw({ what, views: ['front'] })).rejects.toThrow('has one picture and no views')
  // Written anew it is another page.
  page('plain.ts', `console.log('second'); window.ready = true`)
  expect((await draw({ what })).facts.console).toEqual(['log: second'])
})

test('a page entry of ones own is a kind', async () => {
  const kind = page(
    'square.ts',
    `export async function build({ color }, { file }) {
      const note = await file('note.txt')
      const canvas = document.createElement('canvas')
      return {
        says: [color + (note ? '' : ', no note')],
        look({ view }, { width, height }) {
          canvas.width = width; canvas.height = height
          canvas.getContext('2d').fillStyle = color
          canvas.getContext('2d').fillRect(0, 0, view === 'half' ? width / 2 : width, height)
          return { picture: canvas }
        },
      }
    }`,
  )
  const { png, facts } = await draw({ what: { color: 'teal' }, kind, views: ['half', 'whole'] })
  expect(sizeOf(png)).toEqual([320, 142])
  expect(facts.scene).toEqual(['teal, no note'])
})

test('a page that fails or never ends says so, and the next job is drawn', async () => {
  await expect(draw({ what: page('throws.ts', `throw new Error('no such luck')`) })).rejects.toThrow('no such luck')
  const late = page('late.ts', `setTimeout(() => { nothing() }, 1)`)
  await expect(draw({ what: late })).rejects.toThrow('failed before it set `window.ready = true`')
  await expect(draw({ what: page('syntax.ts', `let = = 1`) })).rejects.toThrow("can't be bundled")
  await expect(draw({ what: page('loop.ts', 'while (true) {}'), timeout: 3 })).rejects.toThrow(
    'was not built within 3 s',
  )
  const { facts } = await draw({ what: page('fine.ts', 'window.ready = true') })
  expect(facts.width).toBe(160)
})

test('the libraries come from the folder that is named', async () => {
  const project = join(folder, 'project')
  const fake = join(project, 'node_modules/three')
  mkdirSync(fake, { recursive: true })
  writeFileSync(join(fake, 'package.json'), '{"name": "three", "version": "0.1.2", "main": "./index.js"}')
  writeFileSync(join(fake, 'index.js'), 'export const REVISION = "fake"')
  const what = page('which.ts', `import { REVISION } from 'three'; console.log(REVISION); window.ready = true`)
  const { facts } = await draw({ what, lib: project })
  expect(facts.console).toEqual(['log: fake'])
  expect(facts.libs.three).toContain('0.1.2 (')
  await expect(draw({ what: house(), lib: project })).rejects.toThrow('There is no formhouse in')
})

test('a page reads its own folder and nothing else, whatever the names look like', async () => {
  const inner = join(folder, 'inner #1? ä%20')
  mkdirSync(inner)
  writeFileSync(join(folder, 'secret.txt'), 'secret')
  writeFileSync(join(inner, 'a #?ü.txt'), 'mine')
  symlinkSync(join(folder, 'secret.txt'), join(inner, 'link.txt'))
  const what = join(inner, 'my scene #?%41é.ts')
  const names = ['a #?ü.txt', '../secret.txt', join(folder, 'secret.txt'), 'link.txt']
  writeFileSync(
    what,
    `const all = []
    for (const name of ${JSON.stringify(names)}) {
      const answer = await fetch('/-/file?name=' + encodeURIComponent(name))
      all.push(answer.ok ? await answer.text() : answer.status)
    }
    all.push(await (await fetch(encodeURIComponent('a #?ü.txt'))).text())
    for (const path of ['/..%2Fsecret.txt', '/%ZZ']) all.push((await fetch(path)).status)
    console.log(all.join(' '))
    window.ready = true`,
  )
  const { facts } = await draw({ what })
  expect(facts.console).toContain('log: mine 403 403 403 mine 403 400')
  const refused = facts.console.filter((line) => line.startsWith('refused: '))
  expect(refused).toHaveLength(3)
  expect(refused[0]).toContain('"../secret.txt" is outside')
  expect((await draw({ what, root: folder })).facts.console).toContain('log: mine secret secret secret mine 200 400')
})
