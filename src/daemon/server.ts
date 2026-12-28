/** The daemon: one process with one browser for everybody who asks, over a Unix socket. */
import { renameSync, rmSync, statSync, truncateSync } from 'node:fs'
import { VERSION } from '../root.js'
import { messageOf, ShotError } from '../shot-error.js'
import { Studio, StudioClosed } from '../studio.js'
import type { Job } from '../types.js'
import { answering } from './client.js'
import { takeLock } from './lock.js'
import { logPath, NEW, socketPath } from './place.js'
import type { Answer, Status } from './protocol.js'

/** Minutes without work after which it ends. */
const IDLE = 10
/** Milliseconds to wait for one that is about to begin, or to end. */
const PATIENCE = 8000
/** Bytes of the log that are kept until the next start. */
const LONGEST_LOG = 1_000_000

export interface Daemon {
  socket: string
  stop(): Promise<void>
  /** Resolves when it has ended, by itself or by `stop`. */
  ended: Promise<void>
}

/** Undefined: one is there already. */
export async function startDaemon({ idle = IDLE }: { idle?: number } = {}): Promise<Daemon | undefined> {
  const socket = socketPath()
  const unlock = await alone(socket)
  if (!unlock) return undefined
  try {
    return listen(socket, idle, unlock)
  } catch (error) {
    unlock()
    throw error
  }
}

/** The lock, which only one daemon has; undefined when that one answers. */
async function alone(socket: string): Promise<(() => void) | undefined> {
  for (const began = Date.now(); ; await Bun.sleep(50)) {
    const unlock = takeLock()
    if (unlock) return unlock
    if (await answering(socket)) return undefined
    if (Date.now() > began + PATIENCE) throw new ShotError(`Another daemon has ${socket}, but does not answer.`)
  }
}

/** With the lock: whatever is there of a socket was left behind by one that was killed. */
function listen(socket: string, idle: number, unlock: () => void): Daemon {
  const studio = new Studio()
  const began = Date.now()
  let timer: Timer | undefined
  let jobs = 0
  let stopping: Promise<void> | undefined
  const { promise: ended, resolve: end } = Promise.withResolvers<void>()

  const rest = () => {
    clearTimeout(timer)
    if (stopping) return
    timer = setTimeout(() => void stop(), idle * 60_000)
  }
  const shoot = async (request: Request): Promise<Response> => {
    clearTimeout(timer)
    jobs++
    try {
      const { png, video, facts } = await studio.shoot((await request.json()) as Job, request.signal)
      const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
      return Response.json({ png: text(png), ...(video && { video: text(video) }), facts } satisfies Answer)
    } catch (error) {
      // The client asks the next one.
      if (error instanceof StudioClosed)
        return Response.json({ error: error.message } satisfies Answer, { status: 503 })
      if (!(error instanceof ShotError) && !request.signal.aborted) console.error(error)
      return Response.json({ error: messageOf(error) } satisfies Answer, {
        status: error instanceof ShotError ? 422 : 500,
      })
    } finally {
      if (--jobs === 0) rest()
    }
  }
  const status = (): Status => {
    const seconds = Math.round((Date.now() - began) / 1000)
    return { name: 'formshot', version: VERSION, pid: process.pid, seconds, ...studio.state }
  }

  // Under another name first: the one everybody knows appears at once, when it is listened at and nobody else can open it.
  const early = socket + NEW
  rmSync(early, { force: true })
  const mask = process.umask(0o177)
  let server
  try {
    server = Bun.serve({
      ...{ unix: early, maxRequestBodySize: 200_000_000 },
      // A job says itself how long it may take.
      idleTimeout: 0,
      routes: {
        '/': { GET: () => Response.json(status()) },
        '/shoot': { POST: shoot },
        '/stop': {
          POST: () => {
            setTimeout(() => void stop(), 10)
            return Response.json(status())
          },
        },
      },
      fetch: () =>
        Response.json({ error: 'There are GET /, POST /shoot and POST /stop.' } satisfies Answer, { status: 404 }),
    })
  } finally {
    process.umask(mask)
  }
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      clearTimeout(timer)
      rmSync(socket, { force: true })
      const closed = studio.close()
      await server.stop(true)
      rmSync(early, { force: true })
      // The next one can begin while this one closes its browser.
      unlock()
      await closed
      end()
    })()
    return stopping
  }
  try {
    renameSync(early, socket)
  } catch (error) {
    void server.stop(true)
    throw error
  }
  if ((statSync(logPath(), { throwIfNoEntry: false })?.size ?? 0) > LONGEST_LOG) truncateSync(logPath())
  rest()
  return { socket, stop, ended }
}
