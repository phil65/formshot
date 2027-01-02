/** Where the daemon listens: a folder that is this user's alone. */
import { chmodSync, lstatSync, mkdirSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { VERSION } from '../root.js'
import { ShotError } from '../shot-error.js'

/** What a socket's path may be long at most: 103 bytes on macOS, a few more on Linux. */
const LONGEST = 103
/** After the name of a socket that is listened at already, but not yet known to anybody. */
export const NEW = '.new'

function folder(): string {
  const { XDG_RUNTIME_DIR, FORMSHOT_DIR } = process.env
  if (FORMSHOT_DIR) return resolve(FORMSHOT_DIR)
  return XDG_RUNTIME_DIR ? join(XDG_RUNTIME_DIR, 'formshot') : join(tmpdir(), `formshot-${userInfo().uid}`)
}

/** The folder, made when it isn't there. In a shared `/tmp` somebody else may have made one of that name. */
export function ownFolder(): string {
  const path = folder()
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const found = lstatSync(path)
  if (!found.isDirectory() || found.uid !== userInfo().uid) {
    throw new ShotError(`${path} belongs to somebody else: set FORMSHOT_DIR to a folder of your own.`)
  }
  // One that was named is its owner's business; the socket itself is for this user only.
  if (found.mode & 0o077 && !process.env.FORMSHOT_DIR) chmodSync(path, 0o700)
  return path
}

/** Each version has its own daemon: an old one that still runs doesn't understand a new client. */
export function socketPath(): string {
  const path = join(ownFolder(), `${VERSION}.sock`)
  if (Buffer.byteLength(path + NEW) > LONGEST)
    throw new ShotError(`${path} is too long for a socket: set FORMSHOT_DIR to a shorter one.`)
  return path
}

export const logPath = (): string => join(ownFolder(), `${VERSION}.log`)

export const lockPath = (): string => join(ownFolder(), `${VERSION}.lock`)
