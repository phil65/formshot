/** A clip: which seconds are drawn, how many frames of what size that makes, and which of them are its stills. */
import type { Lasting, Look } from './contract.js'
import { type Plan, planSheet } from './sheet.js'
import { ShotError } from './shot-error.js'
import type { Clip, Job, VideoFormat } from './types.js'

export const FPS = 24
/** Two minutes at 30 a second. */
const MOST_FRAMES = 3600
/** Of all frames together: 32 seconds of 1920 x 1080 at 30 a second. */
const MOST_PIXELS = 2_000_000_000
const STILLS = 8
/** Of a clip that says itself which are worth a look. */
const MOMENTS = 16
/** Of the sheet of stills: models look at about 1568. */
const WIDE = 1600
const TALL = 3200
const LINE = 22

export interface Still {
  /** Counts from 0. */
  frame: number
  label: string
  x: number
  y: number
}

/** What the page draws and encodes. */
export interface ClipPlan {
  /** Of every frame: its cells get the second as `at`. */
  sheet: Plan
  from: number
  fps: number
  frames: number
  /** Without one: MP4 where the browser can. */
  format?: VideoFormat
  stills: { width: number; height: number; size: { width: number; height: number }; line: number; cells: Still[] }
}

export const NO_END = 'A clip needs the second it goes to: --clip 0..3 (clip: {to: 3}).'
const LESS = 'ask for fewer seconds, a lower fps, or smaller pictures (width, height)'

/** A clip that knows its end and its frames. */
export type Span = Clip & { to: number; fps: number }

export function framesOf({ from, to, fps }: Span): number {
  const frames = Math.round((to - from) * fps)
  if (frames < 2)
    throw new ShotError(`A clip from ${from} to ${to} s at ${fps} a second has no two frames: make it longer.`)
  if (frames > MOST_FRAMES) throw new ShotError(`A clip has at most ${MOST_FRAMES} frames, not ${frames}: ${LESS}.`)
  return frames
}

/** The second a frame shows. */
export const secondOf = ({ from, fps }: { from: number; fps: number }, frame: number): number => from + frame / fps

/** What several looks have together, when they have an end: that of the last one. */
export type End = Pick<Lasting, 'seconds' | 'fps' | 'goesOn'>

export function endOf(lasting: Lasting[]): End | undefined {
  const last = lasting.toSorted((a, b) => b.seconds - a.seconds)[0]
  return last && { ...last, ...(lasting.some(({ goesOn }) => goesOn) && { goesOn: true }) }
}

/** Until its end, and not beyond, unless it goes on. */
export function spanOf(clip: Clip, end?: End): Span {
  const { from, to = end?.seconds } = clip
  if (to === undefined) throw new ShotError(NO_END)
  const span = { ...clip, to, fps: clip.fps ?? end?.fps ?? FPS }
  if (!end || (end.goesOn && clip.to !== undefined)) return span
  if (from >= end.seconds)
    throw new ShotError(`It is over at ${end.seconds.toFixed(2)} s: begin before that, not at ${from}.`)
  return { ...span, to: Math.min(to, end.seconds) }
}

/**
 * How many seconds all of it may take when nobody said: a frame of a person takes software up to about a second on a busy
 * computer, and one of a large house, with all its shadows, five.
 */
export const timeFor = (frames: number, { heavy = false }: { heavy?: boolean } = {}): number =>
  Math.min(3600, 60 + frames * (heavy ? 10 : 1))

const even = (pixels: number) => pixels + (pixels % 2)

/** `rows`: of the scene and of the job, as for a sheet. `moments`: seconds to have stills of. A video has even sides: its colours have half the size. */
export function planClip(job: Job, clip: Span, rows: Look[], moments: number[] = []): ClipPlan {
  // Those who move are beside each other: a column of people would be a video nobody can watch.
  const across = job.across ?? rows.length > 1
  const sheet = planSheet({ ...job, rows, across, width: even(job.width), height: even(job.height) })
  const frames = framesOf(clip)
  const pixels = frames * sheet.width * sheet.height
  if (pixels > MOST_PIXELS) {
    const billions = (count: number) => `${(count / 1e9).toFixed(1)} billion`
    throw new ShotError(
      `${frames} frames of ${sheet.width} x ${sheet.height} are ${billions(pixels)} pixels, and a clip has at most ${billions(MOST_PIXELS)}: ${LESS}.`,
    )
  }
  const { from, fps, format } = clip
  return {
    sheet,
    from,
    fps,
    frames,
    ...(format && { format }),
    stills: stillsOf(sheet, clip, shownOf(clip, frames, moments)),
  }
}

/** `count` of a list, evenly spaced, the first and the last among them. */
const some = <T>(list: T[], count: number): T[] =>
  Array.from({ length: count }, (_, i) => list[Math.round((i * (list.length - 1)) / (count - 1))]!)

/** With more of them where the next one is farthest away, up to as many as any clip has. */
function filled(shown: number[]): number[] {
  const all = [...shown]
  while (all.length > 1 && all.length < STILLS) {
    const gaps = all.slice(1).map((frame, i) => frame - all[i]!)
    const widest = Math.max(...gaps)
    if (widest < 2) break
    const at = gaps.indexOf(widest)
    all.splice(at + 1, 0, all[at]! + Math.round(widest / 2))
  }
  return all
}

/** The frames that are stills. */
function shownOf({ from, fps }: Span, frames: number, moments: number[]): number[] {
  const near = moments
    .map((second) => Math.round((second - from) * fps))
    .filter((frame) => frame >= 0 && frame < frames)
  const said = filled([...new Set(near)].sort((a, b) => a - b))
  if (said.length > 1) return some(said, Math.min(MOMENTS, said.length))
  const all = Array.from({ length: frames }, (_, frame) => frame)
  return some(all, Math.min(STILLS, frames))
}

/** Four in a line, or two that are wide. */
function stillsOf({ width, height }: Plan, clip: Span, shown: number[]): ClipPlan['stills'] {
  const count = shown.length
  const columns = Math.min(count, width > height * 2 ? 2 : 4)
  const lines = Math.ceil(count / columns)
  const scale = Math.min(1, WIDE / columns / width, (TALL / lines - LINE) / height)
  const scaled = (side: number) => Math.max(1, Math.floor(side * scale))
  const size = { width: scaled(width), height: scaled(height) }
  const tall = size.height + LINE
  const cells = shown.map((frame, i): Still => {
    const label = `${secondOf(clip, frame).toFixed(2)} s`
    return { frame, label, x: (i % columns) * size.width, y: Math.floor(i / columns) * tall }
  })
  return { width: columns * size.width, height: lines * tall, size, line: LINE, cells }
}
