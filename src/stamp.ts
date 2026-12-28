/** Whether a file is still the one it was, without reading it. */
import { statSync } from 'node:fs'

/** A package keeps the time its files were packed (1985), so the time alone says nothing. */
export function stampOf(path: string): string {
  const found = statSync(path, { throwIfNoEntry: false })
  return found ? [found.ino, found.size, found.mtimeMs, found.ctimeMs].join(':') : 'missing'
}

export type Stamps = ReadonlyMap<string, string>

export const unchanged = (stamps: Stamps): boolean => [...stamps].every(([path, stamp]) => stampOf(path) === stamp)
