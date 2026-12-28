/** One daemon at a time: a lock the system takes back by itself when its process ends, however that happens. */
import { Database, SQLiteError } from 'bun:sqlite'
import { closeSync, openSync } from 'node:fs'
import { lockPath } from './place.js'

/** Gives the lock back; undefined while another process has it. */
export function takeLock(): (() => void) | undefined {
  const path = lockPath()
  // Nobody else may open it, or they could hold it.
  closeSync(openSync(path, 'a', 0o600))
  // Nothing is ever written to it: SQLite is the one way to a system's lock that Bun has on every system.
  const file = new Database(path)
  try {
    file.run('PRAGMA busy_timeout = 0')
    file.run('BEGIN EXCLUSIVE')
    return () => file.close()
  } catch (error) {
    file.close()
    if (error instanceof SQLiteError && error.code?.startsWith('SQLITE_BUSY')) return undefined
    throw error
  }
}
