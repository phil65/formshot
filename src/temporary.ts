/** Where a clip goes that nobody named a file for: a video can only be answered as a path. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VideoFormat } from './types.js'

/** So many clips stay, and none after this process: somebody looks at one soon or not at all. */
export const KEPT = 10

let folder: string | undefined
let count = 0

/** A name for the next one. The one that is too old goes. */
export function temporaryClip(format: VideoFormat): string {
  if (!folder) {
    const made = mkdtempSync(join(tmpdir(), 'formshot-'))
    folder = made
    process.on('exit', () => rmSync(made, { recursive: true, force: true }))
  }
  const old = join(folder, `clip-${++count - KEPT}`)
  for (const ending of ['mp4', 'webm', 'stills.png']) rmSync(`${old}.${ending}`, { force: true })
  return join(folder, `clip-${count}.${format}`)
}
