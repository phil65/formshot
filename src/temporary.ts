/** Where a clip goes that nobody named a file for: a video can only be answered as a path. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VideoFormat } from './types.js'

/** So many clips stay: somebody looks at one soon or not at all. */
export const KEPT = 10

/** The clips of one server, in a folder that goes with it. */
export class TemporaryClips {
  #folder: string | undefined
  #count = 0

  /** A name for the next one. The one that is too old goes. */
  next(format: VideoFormat): string {
    if (!this.#folder) {
      this.#folder = mkdtempSync(join(tmpdir(), 'formshot-'))
      process.on('exit', this.remove)
    }
    const old = join(this.#folder, `clip-${++this.#count - KEPT}`)
    for (const ending of ['mp4', 'webm', 'stills.png']) rmSync(`${old}.${ending}`, { force: true })
    return join(this.#folder, `clip-${this.#count}.${format}`)
  }

  remove = (): void => {
    process.off('exit', this.remove)
    if (this.#folder) rmSync(this.#folder, { recursive: true, force: true })
    this.#folder = undefined
  }
}
