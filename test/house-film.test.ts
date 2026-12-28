import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { planClip, spanOf } from '../src/clip.js'
import { readRequest, type Request, ShotError, Studio } from '../src/index.js'
import { readWords } from '../src/words.js'
import { inside } from './inside.js'
import { anna, house, sizeOf, studioOf } from './studio.js'

const draw = studioOf()

/** In front of the door for half a second, and then beside the house, while it snows. */
const tour = {
  shots: [
    {
      keys: [
        { at: [2, -5, 1.7], look: 'front-door', say: 'Come in' },
        { at: [2, -4, 1.7], seconds: 0.5 },
      ],
    },
    { keys: [{ focus: 'house', from: 'east', seconds: 0.5 }] },
  ],
  things: [{ what: 'scene', keys: [{ snowfall: 1 }, { snowfall: 1, seconds: 1 }] }],
}
const small = { clip: { fps: 6, format: 'webm' } } as const

test('a film: all of it, its stills, and the same from a kept scene and in another browser', async () => {
  const first = await draw({ what: house(), film: tour, ...small })
  const { facts } = first
  const found = await inside(first.video!)
  expect(found).toMatchObject({ codec: 'vp9', width: 160, height: 120, frames: { length: 6 } })
  expect(new Set(found.frames.map(({ bytes }) => bytes)).size).toBeGreaterThan(4)
  expect(facts.clip).toMatchObject({ from: 0, to: 1, frames: 6, fps: 6 })
  // From its first key to its last, and there are only so many frames in between.
  expect(facts.clip!.stills).toEqual([0, 0.167, 0.333, 0.5])
  expect(sizeOf(first.png)).toEqual([640, 142])
  expect(facts.scene.join('\n')).toContain('The film lasts 1 s: shot 1 from 0')
  expect(facts.clip!.dark).toBeUndefined()

  // Something else in between, a film too, must not show.
  const other = await draw({
    what: house(),
    film: [
      { focus: 'house', from: 'north' },
      { orbit: 20, seconds: 0.5 },
    ],
    ...small,
  })
  expect(other.facts.kept).toBe(true)
  expect(other.facts.clip).toMatchObject({ to: 0.5, frames: 3 })
  const again = await draw({ what: house(), film: tour, ...small })
  expect(again.facts.kept).toBe(true)
  expect((await inside(again.video!)).frames).toEqual(found.frames)
  expect(Buffer.from(again.png).equals(Buffer.from(first.png))).toBe(true)

  const studio = new Studio()
  try {
    const picture = await draw({ what: house(), views: ['south'] }, studio)
    const fresh = await draw({ what: house(), film: tour, ...small }, studio)
    expect((await inside(fresh.video!)).frames).toEqual(found.frames)
    // And a film leaves the house as it was.
    const after = await draw({ what: house(), views: ['south'] }, studio)
    expect(Buffer.from(after.png).equals(Buffer.from(picture.png))).toBe(true)
  } finally {
    await studio.close()
  }
})

test('a span of it, and single seconds as pictures', async () => {
  const part = await draw({ what: house(), film: tour, clip: { ...small.clip, from: 0.5, to: 900 } })
  expect(part.facts.clip).toMatchObject({ from: 0.5, to: 1, frames: 3 })
  expect(part.facts.notes.join()).toContain('The film is over at 1.00 s')
  await expect(draw({ what: house(), film: tour, clip: { from: 2 } })).rejects.toThrow('over at 1.00 s')
  const { facts, video } = await draw({ what: house(), film: tour, rows: [{ at: 0.2 }, { at: 0.8 }] })
  expect(video).toBeUndefined()
  expect(facts.pictures.map(({ says }) => says)).toEqual([['second 0.2 of 1, shot 1'], ['second 0.8 of 1, shot 2']])
  // "Come in" is written onto second 0.2, unless nobody wants it there.
  const said = { what: house(), film: tour, rows: [{ at: 0.2 }] }
  const [written, again, silent] = [await draw(said), await draw(said), await draw({ ...said, words: false })]
  expect(Buffer.compare(written.png, again.png)).toBe(0)
  expect(Buffer.compare(written.png, silent.png)).not.toBe(0)
  await expect(draw({ what: house(), film: tour, rows: [{ at: 3 }] })).rejects.toThrow('from 0 to 1 s, not to 3')
})

test('a film with errors is not drawn, and each of them is named', async () => {
  const wrong = { shots: [['kitchn'], [{ focus: 'house' }], [{ focus: 'house', form: 'south' }]] }
  const said = await draw({ what: house(), film: wrong }).catch((error: Error) => error)
  expect(said).toBeInstanceOf(ShotError)
  expect((said as Error).message).toMatch(
    /has errors and is not drawn:\n- shot 1, key 1: .*kitchn.*\n- shot 3, key 1: .*"form"/,
  )
  const program = { shots: [[{ focus: 'house' }]], things: [{ what: 'table', from: 'before' }] }
  await expect(draw({ what: house(), film: program })).rejects.toThrow('things 1: from: before needs a program')
  const two = [{ film: tour }, { film: [{ focus: 'house' }] }]
  await expect(draw({ what: house(), views: two, ...small, clip: { to: 1, fps: 2 } })).rejects.toThrow(
    'One film at a time',
  )
  await expect(draw({ what: house(), clip: { to: 1 } })).rejects.toThrow('A clip of a house is a film')
})

test('what formhouse finds wrong with its way is a warning, and what is dark is said', async () => {
  const given = house()
  given.scene.time = 'night'
  const through = [
    { at: [-1, 1.5, 1.6], look: 'ahead' },
    { at: [2, 1.5, 1.6], look: 'ahead', seconds: 0.5 },
  ]
  const { facts } = await draw({ what: given, film: { shots: [through], out: 0.2 }, ...small })
  expect(facts.warnings.join('\n')).toContain('the wall west')
  expect(facts.clip!.dark!.at(0)![0]).toBeLessThan(0.5)
})

test('one that is kept with the house goes by its name', async () => {
  const given = { ...house(), films: [{ id: 'tour', name: 'A tour', shots: [[{ focus: 'house', seconds: 0.5 }]] }] }
  const { facts } = await draw({ what: given, film: 'a tour', ...small })
  expect(facts.scene).toContain('films: tour')
  expect(facts.clip).toMatchObject({ frames: 3 })
  await expect(draw({ what: given, film: 'tuor' })).rejects.toThrow('no film "tuor", but tour')
})

const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
mkdirSync(join(folder, 'films'))
writeFileSync(join(folder, 'garden.house.json'), JSON.stringify(house()))
const filmFile = (show: string) => `version: 1\nshow: ${show}\nsize: [320, 180]\nshots: [[{focus: house}]]\n`
writeFileSync(join(folder, 'tour.film.yaml'), filmFile('garden.house.json'))
writeFileSync(join(folder, 'films/tour.film.yaml'), filmFile('../garden.house.json'))

test('a film file says which house it shows and how large it is, and names no house outside its folder', () => {
  const read = (request: Request) => readRequest(request, folder)
  const alone = read({ what: 'tour.film.yaml' })
  expect(alone).toMatchObject({ kind: 'house', name: 'garden', width: 320, height: 180, clip: { from: 0, fps: 24 } })
  expect(alone.views).toEqual([{ film: { shots: [[{ focus: 'house' }]] }, label: 'film' }])
  expect(read({ what: 'garden.house.json', film: 'tour.film.yaml' })).toEqual(alone)
  expect(read({ what: 'tour.film.yaml', width: 640 }).width).toBe(640)
  expect(read({ what: 'garden.house.json', film: [{ focus: 'house' }] })).toMatchObject({ width: 1920, height: 1080 })
  expect(read({ what: 'garden.house.json', film: '[{focus: house}]', rows: [{ at: 1 }] })).toMatchObject({
    width: 1024,
  })
  expect(() => read({ what: 'films/tour.film.yaml' })).toThrow(/which is outside .*--root FOLDER/)
  expect(read({ what: 'films/tour.film.yaml', root: '.' })).toMatchObject({ name: 'garden', folder })
  expect(() => read({ what: 'garden.house.json', film: 'tuor.film.yaml' })).toThrow('There is no file')
  expect(() => read({ film: '[{focus: house}]' })).toThrow('does not say what it shows')
  expect(() => read({ what: 'tour.film.yaml', views: ['south'] })).toThrow('has its own camera')
  expect(() => read({ what: 'tour.film.yaml', clip: {}, rows: [{ at: 1 }] })).toThrow('leave out at')
  expect(() => read({ what: anna, film: [] })).toThrow('A person has no films')
})

test('the words of a film', () => {
  const words = (...all: string[]) => readWords(all).request
  expect(words('tour.film.yaml', '-o', 'a.webm')).toMatchObject({ film: 'tour.film.yaml', clip: { format: 'webm' } })
  expect(words('a.house.json', '--film', 'tour', '--fps', '12').clip).toEqual({ fps: 12 })
  expect(words('tour.film.yaml', '--at', '1,2', '-o', 'a.png').clip).toBeUndefined()
  expect(() => words('tour.film.yaml', '-o', 'a.png')).toThrow('A single second is a picture: --at 1.5')
})

test('its stills are the seconds that are worth it, sixteen at most', () => {
  const job = readRequest({ what: house(), film: [{ focus: 'house' }] })
  const stills = (moments: number[]) => planClip(job, spanOf({ from: 0, fps: 10 }, 30), [{}], moments).stills
  expect(stills([1, 4, 4.01, 40]).cells.map(({ frame }) => frame)).toEqual([10, 14, 18, 22, 25, 29, 33, 40])
  const many = stills(Array.from({ length: 29 }, (_, i) => i))
  expect([many.cells.length, many.cells.at(-1)!.frame]).toEqual([16, 280])
  expect(stills([5]).cells).toHaveLength(8)
})
