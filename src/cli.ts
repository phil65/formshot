#!/usr/bin/env bun
/** The command `formshot`. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { answering, stopDaemon } from './daemon/client.js'
import type { Status } from './daemon/protocol.js'
import { startDaemon } from './daemon/server.js'
import { factsText } from './facts.js'
import { HELP } from './guide.js'
import { startMcpServer } from './mcp.js'
import { readRequest } from './request.js'
import { VERSION } from './root.js'
import { shoot } from './shoot.js'
import { messageOf, ShotError } from './shot-error.js'
import { readWords } from './words.js'

const plain = (name: string) => name.replaceAll(/[^\p{L}\p{N}._-]+/gu, '-')

async function draw(args: string[]): Promise<void> {
  const { request, out, json, daemon, help, version, forPeople } = readWords(args)
  if (version) return console.log(VERSION)
  if (help || !(request.what as unknown[]).length) return console.log(HELP)
  const { kind, name } = readRequest(request)
  if (['house', 'page'].includes(kind) && forPeople.length) {
    throw new ShotError(
      `--${forPeople.join(', --')} ${forPeople.length > 1 ? 'are' : 'is'} for people, and this is a ${kind}.`,
    )
  }
  const { png, facts } = await shoot(request, { daemon })
  const path = resolve(out ?? `${plain(name)}.png`)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, png)
  console.log(json ? JSON.stringify({ path, ...facts }, null, 2) : `${path}\n${factsText(facts)}`)
}

const statusText = ({ pid, version, seconds, jobs, scenes, browsers }: Status) =>
  `formshot ${version}, process ${pid}, since ${seconds} s: ${jobs} jobs, ${scenes} scenes, ${browsers} browsers`

async function daemon([what = 'status', ...rest]: string[]): Promise<void> {
  if (what === 'status') {
    const status = await answering()
    return console.log(status ? statusText(status) : 'No daemon runs; the next picture starts one.')
  }
  if (what === 'stop') {
    const status = await stopDaemon()
    return console.log(status ? `Stopped: ${statusText(status)}` : 'No daemon runs.')
  }
  if (what !== 'run') throw new ShotError(`formshot daemon takes status, stop or run, not "${what}".`)
  const idle = rest[0] === undefined ? undefined : Number(rest[0])
  if (idle !== undefined && !(idle > 0))
    throw new ShotError('formshot daemon run takes the minutes without work after which it ends.')
  const running = await startDaemon(idle === undefined ? {} : { idle })
  if (!running) return console.log('A daemon runs already.')
  console.log(`Listening on ${running.socket}`)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => void running.stop())
  await running.ended
}

async function main([first, ...rest]: string[]): Promise<void> {
  if (first === 'mcp') return startMcpServer()
  if (first === 'daemon') return daemon(rest)
  return draw(first === undefined ? [] : [first, ...rest])
}

try {
  await main(Bun.argv.slice(2))
  process.exit(0)
} catch (error) {
  console.error(error instanceof ShotError ? error.message : error instanceof Error ? error.stack : messageOf(error))
  process.exit(1)
}
