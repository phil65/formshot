/** The folder a page may read files from. */
import { realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { ShotError } from './shot-error.js'

/** Whether `path` is `root` or below it. Both as they are, without following links. */
export function isIn(root: string, path: string): boolean {
  const way = relative(root, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/** `folder`: what the input's names are relative to. `wider`: what the caller allows instead, with that folder in it. */
export function placeOf(folder: string, wider?: string): { folder: string; root: string } {
  const real = realpathSync(folder)
  if (wider === undefined) return { folder: real, root: real }
  let root: string
  try {
    root = realpathSync(wider)
  } catch {
    throw new ShotError(`There is no folder ${wider} to be the root.`)
  }
  if (!isIn(root, real))
    throw new ShotError(`The root has to have the folder of the input in it: ${real} is not in ${root}.`)
  return { folder: real, root }
}
