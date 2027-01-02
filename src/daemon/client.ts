/** Asks the daemon, and starts it when there is none. */
import { closeSync, openSync, readFileSync } from 'node:fs'
import { CLI } from '../root.js'
import { ShotError } from '../shot-error.js'
import type { Job, Shot } from '../types.js'
import { logPath, socketPath } from './place.js'
import type { Answer, Status } from './protocol.js'

/** Nobody answers, and none could be started: whoever asked can draw by themselves. */
export class NoDaemon extends Error {
  override name = 'NoDaemon'
}

/** A bug in the daemon: its log has more. Another try would end the same way. */
class DaemonFault extends Error {
  override name = 'DaemonFault'
}

/** Milliseconds for it to begin listening; its browser comes with the first job. */
const START = 12_000

/** The daemon at this socket, when one answers. */
export async function answering(socket = socketPath(), signal?: AbortSignal): Promise<Status | undefined> {
  try {
    const limit = AbortSignal.timeout(5000)
    const wait = signal ? AbortSignal.any([limit, signal]) : limit
    const answer = await fetch('http://formshot/', { unix: socket, signal: wait })
    return (await answer.json()) as Status
  } catch {
    return undefined
  }
}

function runs(pid: number): boolean {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

/** Ends it, and waits until it is gone: it closes its browser first. */
export async function stopDaemon(): Promise<Status | undefined> {
  const socket = socketPath()
  const status = await answering(socket)
  if (!status) return undefined
  try {
    await fetch('http://formshot/stop', { method: 'POST', unix: socket, signal: AbortSignal.timeout(5000) })
  } catch {
    return undefined
  }
  // One in this same process (a test, a host) is gone when it no longer answers.
  const there = async () => (status.pid === process.pid ? Boolean(await answering(socket)) : runs(status.pid))
  for (let tries = 0; tries < 200 && (await there()); tries++) await Bun.sleep(50)
  return status
}

async function launchDaemon(socket: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  // Several may start one at once, and only one of those stays: nobody empties the log of the others.
  const log = openSync(logPath(), 'a', 0o600)
  // A group of its own: it stays when the shell of whoever came first is ended.
  const child = Bun.spawn([process.execPath, CLI, 'daemon', 'run'], {
    ...{ cwd: '/', detached: true, stdin: 'ignore', stdout: log, stderr: log },
    // As it is now: without this it gets the one this process began with, and maybe another FORMSHOT_DIR.
    env: process.env,
  })
  child.unref()
  closeSync(log)
  for (const began = Date.now(); Date.now() < began + START; await Bun.sleep(30)) {
    signal?.throwIfAborted()
    if (await answering(socket, signal)) return
    // Code 0: another one was quicker, and answers in a moment.
    if (child.exitCode) break
  }
  signal?.throwIfAborted()
  const said = readFileSync(logPath(), 'utf8').trim().split('\n').at(-1)
  throw new NoDaemon(`the daemon did not start${said ? `: ${said}` : ''}`)
}

async function post(job: Job, socket: string, signal?: AbortSignal): Promise<Shot> {
  const answer = await fetch('http://formshot/shoot', {
    ...{ method: 'POST', body: JSON.stringify(job), unix: socket },
    // The job has its own time.
    timeout: false,
    ...(signal && { signal }),
  })
  const said = (await answer.json()) as Answer
  // About to end.
  if (answer.status === 503) throw new Error('error' in said ? said.error : '')
  if ('error' in said && answer.status === 500) throw new DaemonFault(`${said.error} (${logPath()} has more)`)
  if ('error' in said) throw new ShotError(said.error)
  const video = said.video === undefined ? undefined : Buffer.from(said.video, 'base64')
  return { png: Buffer.from(said.png, 'base64'), facts: said.facts, ...(video && { video }) }
}

/** Throws a `ShotError` for what is wrong with the job, and `NoDaemon` when there is nobody to ask. */
export async function askDaemon(job: Job, signal?: AbortSignal): Promise<Shot> {
  let socket: string
  try {
    socket = socketPath()
  } catch (error) {
    throw new NoDaemon((error as Error).message)
  }
  for (let tries = 0; ; tries++) {
    try {
      return await post(job, socket, signal)
    } catch (error) {
      if (error instanceof ShotError || error instanceof DaemonFault || signal?.aborted) throw error
      // None there, or it ended in this moment.
      if (tries === 2) throw new NoDaemon(`the daemon ended while it was drawing (${logPath()} may say why)`)
      await launchDaemon(socket, signal)
    }
  }
}
