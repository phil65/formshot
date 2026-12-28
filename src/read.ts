/** Texts and files, as somebody gives them. */
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'yaml'
import { messageOf, ShotError } from './shot-error.js'

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether a word is the thing itself and not the name of its file. */
export const isText = (word: string): boolean => /^\s*[{[<]/.test(word) || word.includes('\n')

export function readText(text: string, name: string): unknown {
  try {
    return parse(text)
  } catch (error) {
    throw new ShotError(`${name} can't be read as YAML or JSON: ${messageOf(error)}`)
  }
}

export function pathOf(word: string, cwd: string): string {
  const path = resolve(cwd, word)
  if (!existsSync(path)) {
    throw new ShotError(
      `There is no file ${path}. Give a path, or the text itself: '{body: {build: woman}}', '<svg …>'.`,
    )
  }
  if (!statSync(path).isFile()) throw new ShotError(`${path} is a folder: name the file in it.`)
  return path
}
