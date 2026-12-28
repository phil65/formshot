/** The daemon: one process with one browser for everybody who asks, over a Unix socket. */
import { chmodSync, linkSync, lstatSync, unlinkSync } from 'node:fs'
import { VERSION } from '../root.js'
import { messageOf, ShotError } from '../shot-error.js'
import { Studio } from '../studio.js'
import type { Job } from '../types.js'
import { answering } from './client.js'
import { socketPath } from './place.js'
import type { Answer, Status } from './protocol.js'

/** Minutes without work after which it ends. */
const IDLE = 10

export interface Daemon {
  socket: string
  stop(): Promise<void>
  /** Resolves when it has ended, by itself or by `stop`. */
  ended: Promise<void>
}

/** Undefined: one is there already. */
export async function startDaemon({ idle = IDLE }: { idle?: number } = {}): Promise<Daemon | undefined> {
  const socket = socketPath()
  if (await answering(socket)) return undefined
  const studio = new Studio()
  const began = Date.now()
  let timer: Timer | undefined
  let jobs = 0
  const { promise: ended, resolve: end } = Promise.withResolvers<void>()

  const rest = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void stop(), idle * 60_000)
  }
  const shoot = async (request: Request): Promise<Response> => {
    clearTimeout(timer)
    jobs++
    try {
      const { png, facts } = await studio.shoot((await request.json()) as Job, request.signal)
      return Response.json({ png: Buffer.from(png).toString('base64'), facts } satisfies Answer)
    } catch (error) {
      if (!(error instanceof ShotError)) console.error(error)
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

  // It listens under a name of its own first: the one everybody knows appears at once, whole, and only one can have it.
  const mine = `${socket}.${process.pid}`
  remove(mine)
  const server = Bun.serve({
    unix: mine,
    // A job says itself how long it may take.
    idleTimeout: 0,
    maxRequestBodySize: 200_000_000,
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
  chmodSync(mine, 0o600)
  const inode = lstatSync(mine).ino

  let stopping: Promise<void> | undefined
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      clearTimeout(timer)
      // Only its own: another daemon may have taken the name since.
      if (lstatSync(socket, { throwIfNoEntry: false })?.ino === inode) remove(socket)
      await server.stop(true)
      remove(mine)
      await studio.close()
      end()
    })()
    return stopping
  }
  if (!(await take(mine, socket))) {
    await stop()
    return undefined
  }
  remove(mine)
  rest()
  return { socket, stop, ended }
}

/** Gives the socket its known name; false when a daemon that answers has it. */
async function take(mine: string, socket: string): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    try {
      linkSync(mine, socket)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if (await answering(socket)) return false
      // Left behind by one that was killed.
      remove(socket)
    }
  }
  return false
}

function remove(path: string): void {
  try {
    unlinkSync(path)
  } catch {
    // It is not there.
  }
}
