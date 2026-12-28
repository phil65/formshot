import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRequest, type Request } from '../src/index.js'
import { planClip, spanOf, timeFor } from '../src/clip.js'
import { readWords } from '../src/words.js'
import { inside } from './inside.js'
import { anna, sizeOf, studioOf } from './studio.js'

const draw = studioOf()

const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
function page(name: string, text: string): string {
  const path = join(folder, name)
  writeFileSync(path, text)
  return path
}
const ball = page(
  'ball.ts',
  `export async function build() {
    const canvas = document.createElement('canvas')
    return {
      moves: true,
      async look({ at = 0, wait = 0, paper }, { width, height }) {
        await new Promise((done) => setTimeout(done, wait))
        canvas.width = width; canvas.height = height
        const pen = canvas.getContext('2d')
        if (paper) { pen.fillStyle = paper; pen.fillRect(0, 0, width, height) }
        pen.fillStyle = 'crimson'
        pen.fillRect(at * 160, 60, 30, 30)
        return { picture: canvas, says: ['at ' + at] }
      },
    }
  }`,
)

const webm = { to: 0.5, fps: 8, format: 'webm' } as const

test('a person who walks: a video, its stills, and the same again from the scene that is kept', async () => {
  const request: Request = {
    ...{ what: anna, options: { body: 'coarse' }, views: ['side'], clip: webm },
    rows: [{ orders: [{ go: { to: [0, 0, 3] } }] }],
  }
  const { png, video, facts } = await draw(request)
  const found = await inside(video!)
  expect(found).toMatchObject({ codec: 'vp9', width: 160, height: 120 })
  expect(found.frames.map(({ at }) => at)).toEqual([0, 0.125, 0.25, 0.375])
  expect(sizeOf(png)).toEqual([640, 142])
  expect([facts.width, facts.height]).toEqual([640, 142])
  expect(facts.clip).toMatchObject({ format: 'webm', frames: 4, fps: 8, from: 0, to: 0.5, bytes: video!.length })
  expect(facts.clip!.stills).toEqual([0, 0.125, 0.25, 0.375])
  expect(facts.pictures[0]!.says[0]).toContain('Anna')

  const again = await draw(request)
  expect(again.facts.kept).toBe(true)
  expect((await inside(again.video!)).frames).toEqual(found.frames)
  expect(Buffer.from(again.png).equals(Buffer.from(png))).toBe(true)
  // They are other frames, not one drawn four times.
  expect(new Set(found.frames.map(({ bytes }) => bytes)).size).toBe(4)
  await expect(draw({ ...request, rows: [{}] })).rejects.toThrow('Nobody moves in this clip')
})

test('a page that says it moves; sides are even, and what it says comes once', async () => {
  const { png, video, facts } = await draw({ what: ball, clip: { ...webm, from: 1, to: 2 }, width: 161, height: 121 })
  expect(await inside(video!)).toMatchObject({ width: 162, height: 122, frames: { length: 8 } })
  expect(sizeOf(png)).toEqual([648, 288])
  expect(facts.pictures[0]!.says).toEqual(['at 1'])
  expect(facts.notes.join()).toContain('even sides')
  const still = page(
    'still.ts',
    'export const build = () => ({ look: () => ({ picture: new OffscreenCanvas(9, 9) }) })',
  )
  await expect(draw({ what: still, clip: webm })).rejects.toThrow('has to return `moves: true`')
  const plain = page('plain.ts', 'window.ready = true')
  await expect(draw({ what: plain, clip: webm })).rejects.toThrow("is photographed as it is and can't move")
})

test('a picture that is clear in places shows nothing of the frame before', async () => {
  const clear = await draw({ what: ball, clip: webm })
  const white = await draw({ what: ball, clip: webm, rows: [{ paper: 'white' }] })
  expect(Buffer.from(clear.png).equals(Buffer.from(white.png))).toBe(true)
  expect((await inside(clear.video!)).frames).toEqual((await inside(white.video!)).frames)
})

test('whoever moves can have somebody beside them who stands', async () => {
  const walks = { orders: [{ go: { to: [0, 0, 3] } }] }
  const request = { what: anna, options: { body: 'coarse' }, clip: { ...webm, to: 0.25 } }
  for (const rows of [
    [walks, { pose: 'sit' }],
    [{ mood: 'smile' }, walks],
  ]) {
    const { facts } = await draw({ ...request, rows, views: ['front', 'face'] })
    expect(facts.pictures).toHaveLength(4)
    expect(facts.clip).toMatchObject({ width: 320, height: 284, frames: 2 })
  }
})

test('whenever it is cancelled, the scene stays and has nothing to complain about', async () => {
  await draw({ what: ball })
  for (let after = 20; after <= 300; after += 40) {
    const stop = new AbortController()
    setTimeout(() => stop.abort(new Error('nobody waits')), after)
    const ended = await draw({ what: ball, clip: webm }, undefined, stop.signal).catch((error: Error) => error.message)
    if (typeof ended === 'string') expect(ended).toBe('nobody waits')
    const { facts } = await draw({ what: ball })
    expect([facts.kept, facts.console]).toEqual([true, []])
  }
})

test('one that nobody waits for ends between two frames, and the scene stays', async () => {
  await draw({ what: ball })
  const stop = new AbortController()
  setTimeout(() => stop.abort(new Error('nobody waits')), 1000)
  const long = { what: ball, rows: [{ wait: 100 }], clip: { to: 60, fps: 10, format: 'webm' as const } }
  const began = performance.now()
  await expect(draw(long, undefined, stop.signal)).rejects.toThrow('nobody waits')
  const { facts } = await draw({ what: ball })
  expect(facts.kept).toBe(true)
  // All of it would take a minute.
  expect(performance.now() - began).toBeLessThan(30_000)
})

const mp4 = await draw({ what: ball, clip: { ...webm, format: 'mp4' } }).catch((error: Error) => error)

test('without H.264 the message says what to write, and without a wish it is a WebM', async () => {
  const { facts } = await draw({ what: ball, clip: { to: 0.5, fps: 8 } })
  expect(facts.clip!.format).toBe(mp4 instanceof Error ? 'webm' : 'mp4')
  if (mp4 instanceof Error) expect(mp4.message).toContain('write a .webm instead')
})

test.skipIf(mp4 instanceof Error)('an MP4, where the browser has H.264', async () => {
  const { video, facts } = mp4 as Exclude<typeof mp4, Error>
  expect(await inside(video!)).toMatchObject({ codec: 'avc', width: 160, height: 120, frames: { length: 4 } })
  expect(facts.clip!.codec).toStartWith('avc1.')
})

test('what is wrong with a clip is said before anything is drawn', () => {
  const read = (request: Partial<Request>) => () => readRequest({ what: '{body: {build: man}}', ...request })
  expect(read({ clip: {} })).toThrow('A clip needs the second it goes to')
  expect(read({ clip: { to: 200 } })).toThrow('at most 3600 frames, not 4800')
  expect(read({ clip: { from: 3, to: 1 } })).toThrow('make it longer')
  expect(read({ clip: { too: 3 } as never })).toThrow('A clip has no "too"')
  expect(read({ clip: { to: 1 }, rows: [{ at: 1 }] })).toThrow('leave out at')
  expect(read({ clip: { to: 3 } })().timeout).toBeUndefined()
  expect([timeFor(72), timeFor(72, { heavy: true }), timeFor(3600)]).toEqual([132, 780, 3600])
  const large = read({ clip: { to: 100 }, width: 1920, height: 1080 })()
  expect(() => planClip(large, spanOf(large.clip!, undefined), [{}])).toThrow(
    '5.0 billion pixels, and a clip has at most 2.0 billion',
  )
})

test('the words of a clip, and the name that says its format', () => {
  const clip = (...words: string[]) => readWords(['{}', ...words]).request.clip
  expect(clip('--clip', '1..3', '--fps', '12', '-o', 'a.webm')).toEqual({ from: 1, to: 3, fps: 12, format: 'webm' })
  expect(clip('--clip', '3')).toEqual({ from: 0, to: 3, fps: 24 })
  const across = (...words: string[]) => readWords(['a.yaml', 'b.yaml', '--clip', '3', ...words]).request.across
  expect([across(), across('--across'), across('--no-across')]).toEqual([undefined, true, false])
  const words = (...flags: string[]) => readWords(['tour.film.yaml', ...flags]).request.words
  expect([words(), words('--no-words')]).toEqual([undefined, false])
  expect(readRequest({ what: '{}', kind: 'person', words: false }).words).toBe(false)
  expect(() => clip('--clip', '0..3', '-o', 'a.png')).toThrow('.mp4 (H.264) or .webm (VP9)')
  expect(() => clip('-o', 'a.mp4')).toThrow('--clip 0..3')
  expect(() => clip('--fps', '12')).toThrow('--clip 0..3 --fps 12')
})

test('several people are beside each other, and few of many frames are stills', () => {
  const job = readRequest({ what: ['{body: {build: man}}', '{body: {build: woman}}'], clip: { to: 3 } })
  const { sheet, stills } = planClip(job, spanOf(job.clip!, undefined), [{ who: 0 }, { who: 1 }])
  expect([sheet.width, sheet.height]).toEqual([800, 662])
  expect(stills.cells.map(({ frame }) => frame)).toEqual([0, 10, 20, 30, 41, 51, 61, 71])
  expect(stills.cells[4]).toMatchObject({ label: '1.71 s', x: 0, y: 353 })
})

test('many people are planned as the clip they make, not as a sheet that nobody asked for', async () => {
  const rows = Array.from({ length: 70 }, (_, wait) => ({ wait }))
  const job = { what: ball, rows, height: 240, labels: false, clip: { ...webm, to: 0.25 } }
  expect((await draw(job)).facts.clip).toMatchObject({ width: 11_200, height: 240 })
})

test('the sheet of stills stays small enough for a canvas, however tall a frame is', () => {
  const request = { what: ball, clip: { to: 1, fps: 8 }, width: 400, height: 8192, views: ['a', 'b'] }
  const job = readRequest({ ...request, labels: false, across: false, rows: [{}] })
  const tall = planClip(job, spanOf(job.clip!, undefined), [{}])
  expect(tall.stills.height).toBeLessThanOrEqual(3200)
  expect(tall.stills.width).toBeGreaterThan(0)
})
