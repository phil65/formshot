/** A clip: which seconds are drawn, how many frames of what size that makes, and which of them are its stills. */
import type { Look } from './contract.js'
import { type Plan, planSheet } from './sheet.js'
import { ShotError } from './shot-error.js'
import type { Clip, Job, VideoFormat } from './types.js'

export const FPS = 24
/** Two minutes at 30 a second. */
const MOST_FRAMES = 3600
/** Of all frames together: 32 seconds of 1920 x 1080 at 30 a second. */
const MOST_PIXELS = 2_000_000_000
const STILLS = 8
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

const LESS = 'ask for fewer seconds, a lower fps, or smaller pictures (width, height)'

export function framesOf({ from, to, fps }: Clip): number {
  const frames = Math.round((to - from) * fps)
  if (frames < 2)
    throw new ShotError(`A clip from ${from} to ${to} s at ${fps} a second has no two frames: make it longer.`)
  if (frames > MOST_FRAMES) throw new ShotError(`A clip has at most ${MOST_FRAMES} frames, not ${frames}: ${LESS}.`)
  return frames
}

/** The second a frame shows. */
export const secondOf = ({ from, fps }: { from: number; fps: number }, frame: number): number => from + frame / fps

const even = (pixels: number) => pixels + (pixels % 2)

/** `rows`: of the scene and of the job, as for a sheet. A video has even sides: its colours have half the size. */
export function planClip(job: Job, clip: Clip, rows: Look[]): ClipPlan {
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
  return { sheet, from, fps, frames, ...(format && { format }), stills: stillsOf(sheet, clip, frames) }
}

/** Evenly spaced, the first and the last frame among them; four in a line, or two that are wide. */
function stillsOf({ width, height }: Plan, clip: Clip, frames: number): ClipPlan['stills'] {
  const count = Math.min(STILLS, frames)
  const columns = Math.min(count, width > height * 2 ? 2 : 4)
  const lines = Math.ceil(count / columns)
  const scale = Math.min(1, WIDE / columns / width, (TALL / lines - LINE) / height)
  const scaled = (side: number) => Math.max(1, Math.floor(side * scale))
  const size = { width: scaled(width), height: scaled(height) }
  const tall = size.height + LINE
  const cells = Array.from({ length: count }, (_, i): Still => {
    const frame = Math.round((i * (frames - 1)) / (count - 1))
    const label = `${secondOf(clip, frame).toFixed(2)} s`
    return { frame, label, x: (i % columns) * size.width, y: Math.floor(i / columns) * tall }
  })
  return { width: columns * size.width, height: lines * tall, size, line: LINE, cells }
}
