import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { studioOf } from './studio.js'

// One scene is kept, so every other input pushes it out.
const draw = studioOf({ scenes: 1 })

const kind = join(mkdtempSync(join(tmpdir(), 'formshot-')), 'slow.ts')
writeFileSync(
  kind,
  `const wait = (time) => new Promise((done) => setTimeout(done, time))
  export async function build({ name, building = 0, loop }) {
    while (loop) {}
    await wait(building)
    return {
      says: [name],
      async look({ view, drawing = 0 }, { width, height }) {
        await wait(drawing)
        return { picture: new OffscreenCanvas(width, height) }
      },
    }
  }`,
)
const slow = (drawing: number) => [{ view: 'slow', drawing }]

test('two who want the same at once get the same scene', async () => {
  const what = { name: 'same', building: 500 }
  const shots = await Promise.all([draw({ what, kind }), draw({ what, kind, views: ['a', 'b'] })])
  expect(shots.map(({ facts }) => facts.kept).sort()).toEqual([false, true])
})

test('whoever runs out of time while another one draws takes nothing from it', async () => {
  const what = { name: 'turns' }
  await draw({ what, kind })
  const first = draw({ what, kind, views: slow(3000) })
  await Bun.sleep(200)
  await expect(draw({ what, kind, timeout: 1 })).rejects.toThrow('took more than 1 s')
  expect((await first).facts.kept).toBe(true)
  // The page is still there, but not after a drawing that itself takes too long.
  expect((await draw({ what, kind })).facts.kept).toBe(true)
  await expect(draw({ what, kind, views: slow(60_000), timeout: 1 })).rejects.toThrow('took more than 1 s')
  expect((await draw({ what, kind })).facts.kept).toBe(false)
})

test('one that never ends holds up nobody', async () => {
  let over = false
  const endless = draw({ what: { name: 'loop', loop: true }, kind, timeout: 20 }).finally(() => (over = true))
  endless.catch(() => {})
  await Bun.sleep(300)
  await draw({ what: { name: 'one' }, kind })
  await draw({ what: { name: 'two' }, kind })
  expect(over).toBe(false)
  await expect(endless).rejects.toThrow('was not built within 20 s')
})
