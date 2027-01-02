#!/usr/bin/env bun
/** The command `formshot`. */
import { answering, stopDaemon } from './daemon/client.js'
import type { Status } from './daemon/protocol.js'
import { factsText } from './facts.js'
import { HELP } from './guide.js'
import { say } from './output.js'
import { readRequest } from './request.js'
import { VERSION } from './root.js'
import { shoot } from './shoot.js'
import { messageOf, ShotError } from './shot-error.js'
import { write } from './video.js'
import { readWords } from './words.js'

const print = (text: string) => say(`${text}\n`)

/** Goes off when somebody ends the command: a browser it has opened is closed first. */
const stopped = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => stopped.abort())

const plain = (name: string) => name.replaceAll(/[^\p{L}\p{N}._-]+/gu, '-')

async function draw(args: string[]): Promise<void> {
  const { request, out, json, daemon, help, version, forPeople } = readWords(args)
  if (version) return print(VERSION)
  const nothing = request.film === undefined && ![request.what].flat().length
  if (help || nothing) return print(HELP)
  const { kind, name, own } = readRequest(request)
  // A film has seconds, and a page (or a kind of one's own) can move, too.
  const timed = !own || ['page', 'svg', 'formmotion'].includes(kind) || request.film !== undefined
  const strange = kind === 'person' ? [] : forPeople.filter((flag) => !(timed && flag === 'at'))
  if (strange.length) {
    throw new ShotError(
      `--${strange.join(', --')} ${strange.length > 1 ? 'are' : 'is'} for people, and this is a ${kind}.`,
    )
  }
  const shot = await shoot(request, { daemon, signal: stopped.signal })
  stopped.signal.throwIfAborted()
  const { facts } = shot
  const { path, stills } = write(out ?? `${plain(name)}.${facts.clip?.format ?? 'png'}`, shot)
  if (json) return print(JSON.stringify({ path, stills, ...facts }, null, 2))
  await print([path, ...(stills ? [`stills: ${stills}`] : []), factsText(facts)].join('\n'))
}

const statusText = ({ pid, version, seconds, jobs, scenes, browsers }: Status) =>
  `formshot ${version}, process ${pid}, since ${seconds} s: ${jobs} jobs, ${scenes} scenes, ${browsers} browsers`

async function daemon([what = 'status', ...rest]: string[]): Promise<void> {
  if (what === 'status') {
    const status = await answering()
    return print(status ? statusText(status) : 'No daemon runs; the next picture starts one.')
  }
  if (what === 'stop') {
    const status = await stopDaemon()
    return print(status ? `Stopped: ${statusText(status)}` : 'No daemon runs.')
  }
  if (what !== 'run') throw new ShotError(`formshot daemon takes status, stop or run, not "${what}".`)
  const idle = rest[0] === undefined ? undefined : Number(rest[0])
  if (idle !== undefined && !(idle > 0))
    throw new ShotError('formshot daemon run takes the minutes without work after which it ends.')
  const { startDaemon } = await import('./daemon/server.js')
  const running = await startDaemon(idle === undefined ? {} : { idle })
  if (!running) return print('A daemon runs already.')
  await print(`Listening on ${running.socket}`)
  const stop = () => void running.stop()
  if (stopped.signal.aborted) stop()
  stopped.signal.addEventListener('abort', stop)
  await running.ended
}

async function main([first, ...rest]: string[]): Promise<void> {
  if (first === 'mcp') {
    const { startMcpServer } = await import('./mcp.js')
    return startMcpServer({ signal: stopped.signal })
  }
  if (first === 'daemon') return daemon(rest)
  return draw(first === undefined ? [] : [first, ...rest])
}

/** Of a command that a signal has ended, as shells have it. */
const ENDED = 130

try {
  await main(Bun.argv.slice(2))
  process.exit(0)
} catch (error) {
  if (stopped.signal.aborted) process.exit(ENDED)
  const text = error instanceof ShotError ? error.message : error instanceof Error ? error.stack : messageOf(error)
  await say(`${text}\n`, process.stderr)
  process.exit(1)
}
