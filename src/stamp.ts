/** Whether a file is still the one it was, without reading it. */
import { statSync } from 'node:fs'

/**
 * A package keeps the time its files were packed (1985), so that alone says nothing. The time of the last change of any kind
 * (ctime) says too much: every other project that installs the same package links the same file once more.
 */
export function stampOf(path: string): string {
  const found = statSync(path, { throwIfNoEntry: false })
  return found ? [found.ino, found.size, found.mtimeMs, found.birthtimeMs].join(':') : 'missing'
}

export type Stamps = ReadonlyMap<string, string>

export const unchanged = (stamps: Stamps): boolean => [...stamps].every(([path, stamp]) => stampOf(path) === stamp)
