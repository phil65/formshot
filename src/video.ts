/** The files of an answer: the picture, or the video with its stills beside it. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { ShotError } from './shot-error.js'
import type { ClipWish, Shot, VideoFormat } from './types.js'

const isVideo = (ending: string): ending is VideoFormat => ending === 'mp4' || ending === 'webm'

/** The clip with the format that its file is named after. Undefined: a picture is asked for, and `path` is one. */
export function clipFor(path: string | undefined, clip: ClipWish | undefined): ClipWish | undefined {
  const ending = path === undefined ? '' : extname(path).slice(1).toLowerCase()
  if (!clip) {
    if (isVideo(ending))
      throw new ShotError(`${path} is a video, which needs its seconds: --clip 0..3 (clip: {to: 3}).`)
    return undefined
  }
  if (path === undefined) return clip
  if (!isVideo(ending))
    throw new ShotError(
      `A clip is written as .mp4 (H.264) or .webm (VP9), not as ${path}. A single second is a picture: --at 1.5.`,
    )
  if (clip.format !== undefined && clip.format !== ending)
    throw new ShotError(`${path} is not ${clip.format}: leave out the format, the name says it.`)
  return { ...clip, format: ending }
}

export interface Written {
  path: string
  /** The sheet of stills of a clip. */
  stills?: string
}

/** Writes what was drawn. The stills of `run.mp4` are `run.stills.png`. */
export function write(to: string, { png, video }: Shot): Written {
  const path = resolve(to)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, video ?? png)
  if (!video) return { path }
  const stills = `${path.slice(0, -extname(path).length)}.stills.png`
  writeFileSync(stills, png)
  return { path, stills }
}
