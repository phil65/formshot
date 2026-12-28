import type { Request, Shot } from './types.js'
import { askDaemon, NoDaemon } from './daemon/client.js'
import { readRequest } from './request.js'
import { shootAlone } from './studio.js'

export interface ShootOptions {
  /**
   * True: the daemon draws, which keeps the browser and the scene for the next picture; it is started when none answers,
   * and without one the picture is drawn here. Default false: here, in a browser for this one picture.
   */
  daemon?: boolean
  /** What relative paths start from. */
  cwd?: string
  signal?: AbortSignal
}

/** A picture (PNG) of what is asked for, and the facts about it. */
export async function shoot(request: Request, { daemon = false, cwd, signal }: ShootOptions = {}): Promise<Shot> {
  const job = readRequest(request, cwd)
  if (!daemon) return shootAlone(job)
  try {
    return await askDaemon(job, signal)
  } catch (error) {
    if (!(error instanceof NoDaemon)) throw error
    const shot = await shootAlone(job)
    shot.facts.notes = [...shot.facts.notes, `Drawn without the daemon: ${error.message}.`]
    return shot
  }
}
