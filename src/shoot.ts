import type { Job, Request, Shot } from './types.js'
import { askDaemon, NoDaemon } from './daemon/client.js'
import { readRequest } from './request.js'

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

/** What draws is only loaded when it does: mostly the daemon draws. */
const drawHere = async (job: Job, signal?: AbortSignal): Promise<Shot> => {
  const { shootAlone } = await import('./studio.js')
  return shootAlone(job, signal)
}

/** A picture (PNG) of what is asked for, and the facts about it. */
export async function shoot(request: Request, { daemon = false, cwd, signal }: ShootOptions = {}): Promise<Shot> {
  const job = readRequest(request, cwd)
  if (!daemon) return drawHere(job, signal)
  try {
    return await askDaemon(job, signal)
  } catch (error) {
    if (!(error instanceof NoDaemon)) throw error
    const shot = await drawHere(job, signal)
    shot.facts.notes = [...shot.facts.notes, `Drawn without the daemon: ${error.message}.`]
    return shot
  }
}
