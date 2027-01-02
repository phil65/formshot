import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, lstatSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { answering, askDaemon, readRequest, startDaemon, stopDaemon } from '../src/index.js'
import { CLI, VERSION } from '../src/root.js'
import { anna, house, patient, SMALL, sizeOf } from './studio.js'

patient()
// A folder of its own: whatever daemon this computer has is left alone.
const folder = mkdtempSync(join(tmpdir(), 'formshot-'))
const before = process.env.FORMSHOT_DIR
beforeAll(() => void (process.env.FORMSHOT_DIR = folder))
afterAll(async () => {
  await stopDaemon()
  if (before === undefined) delete process.env.FORMSHOT_DIR
  else process.env.FORMSHOT_DIR = before
})
const person = join(folder, 'anna.person.yaml')
writeFileSync(person, anna)

const textOf = (stream: ReadableStream<Uint8Array>) => new Response(stream).text()
const run = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, CLI, ...args], {
    cwd: folder,
    env: process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([textOf(child.stdout), textOf(child.stderr), child.exited])
  return { out, err, code }
}
const FLAGS = ['--software', '--size', '160x120', '--body', 'coarse', '--timeout', '150']

test('the first who asks starts it, everybody has the same one, and a second look skips the build', async () => {
  expect((await run('daemon', 'status')).out).toContain('No daemon runs')
  const [one, two] = await Promise.all([run(person, ...FLAGS), run(person, ...FLAGS, '--view', 'face', '-o', 'b.png')])
  expect([one.err, two.err, one.code, two.code]).toEqual(['', '', 0, 0])
  expect(one.out.split('\n')[0]).toBe(join(folder, 'anna.png'))
  expect(sizeOf(await Bun.file(join(folder, 'b.png')).bytes())).toEqual([160, 120])

  const status = (await answering())!
  expect(status).toMatchObject({ version: VERSION, scenes: 1, browsers: 1 })
  const job = readRequest({ ...SMALL, what: person, options: { body: 'coarse' }, views: ['bust'] })
  const { facts } = await askDaemon(job)
  expect(facts.kept).toBe(true)
  expect(facts.seconds.build).toBeUndefined()
  // Another one gives way.
  expect(await startDaemon()).toBeUndefined()
  expect((await answering())!.pid).toBe(status.pid)
  expect(lstatSync(join(folder, `${VERSION}.sock`)).mode & 0o777).toBe(0o600)
})

test('what is wrong comes back as it is, with a code', async () => {
  const { err, code } = await run(person, ...FLAGS, '--view', 'nose')
  expect(err).toStartWith('There is no view "nose"')
  expect(code).toBe(1)
})

test('CLI allows --at with a custom page kind', async () => {
  const kind = join(folder, 'anim.ts')
  writeFileSync(
    kind,
    `export const build = () => ({
      moves: true,
      look: ({ at = 0 }, { width, height }) => ({ picture: new OffscreenCanvas(width, height), says: ['at ' + at] }),
    })`,
  )
  const data = join(folder, 'empty.json')
  writeFileSync(data, '{}')
  const { out, err, code } = await run(
    data,
    '--kind',
    kind,
    '--at',
    '0,1',
    '--software',
    '--size',
    '64x64',
    '-o',
    'anim.png',
  )
  expect([err, code]).toEqual(['', 0])
  expect(out).toContain('at 0')
  expect(out).toContain('at 1')
})

test('the MCP server gives the picture and the facts', async () => {
  const child = Bun.spawn([process.execPath, CLI, 'mcp'], {
    cwd: folder,
    env: process.env,
    stdin: 'pipe',
    stdout: 'pipe',
  })
  const call = {
    name: 'take_picture',
    arguments: { ...SMALL, what: person, options: { body: 'coarse' }, longest: 80, save: 'c.png' },
  }
  const send = (id: number | undefined, method: string, params: object) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  send(1, 'initialize', { protocolVersion: '2025-06-18' })
  send(undefined, 'notifications/initialized', {})
  send(2, 'tools/list', {})
  send(3, 'tools/call', call)
  send(4, 'tools/call', { name: 'take_picture', arguments: { what: 'nothing.yaml' } })
  const clip = { to: 0.5, fps: 4, format: 'webm' }
  const walk = { what: person, rows: [{ orders: [{ go: { to: [0, 0, 3] } }] }], clip, options: { body: 'coarse' } }
  send(5, 'tools/call', { name: 'take_picture', arguments: { ...SMALL, ...walk } })
  send(6, 'tools/call', { name: 'take_picture', arguments: { ...SMALL, ...walk, save: 'walk.webm' } })
  const film = [{ focus: 'house' }, { orbit: 40, seconds: 0.5 }]
  const flight = { what: JSON.stringify(house()), film, clip: { fps: 4, format: 'webm' }, save: 'around.webm' }
  send(7, 'tools/call', { name: 'take_picture', arguments: { ...SMALL, ...flight } })
  const tall =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="1600"><rect width="16" height="1600" fill="red"/></svg>'
  send(8, 'tools/call', { name: 'take_picture', arguments: { what: tall, software: true, longest: 1568 } })
  child.stdin.end()
  const answers = (await textOf(child.stdout))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const result = (id: number) => answers.find((one) => one.id === id).result
  expect(answers).toHaveLength(8)
  expect(result(1)).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'formshot' } })
  expect(result(2).tools).toHaveLength(1)
  const [image, text] = result(3).content
  expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' })
  expect(sizeOf(Buffer.from(image.data, 'base64'))).toEqual([80, 60])
  expect(sizeOf(await Bun.file(join(folder, 'c.png')).bytes())).toEqual([160, 120])
  expect(text.text).toStartWith(`${join(folder, 'c.png')} has the whole picture`)
  expect(text.text).toEndWith('sent as PNG, 80 x 60')
  expect(text.text).toContain('scene was there')
  expect(result(4)).toMatchObject({ isError: true })

  // Of a clip the stills are the picture, and the video is a file that the text names.
  const [stills, paths] = result(5).content
  expect(sizeOf(Buffer.from(stills.data, 'base64'))).toEqual([320, 142])
  const video = /^(\S+\.webm) is the video$/m.exec(paths.text)![1]!
  expect(paths.text).toContain(`${video.replace('.webm', '.stills.png')} has its stills`)
  // Without a name of one's own it is gone with the server.
  expect(paths.text).toContain('Both are temporary')
  expect(existsSync(dirname(video))).toBe(false)
  expect(result(7).content[1].text).toContain('The film lasts 0.5 s')
  expect(sizeOf(await Bun.file(join(folder, 'around.stills.png')).bytes())).toEqual([320, 142])
  expect(result(6).content[1].text).not.toContain('temporary')
  // The mark of its container.
  expect(Buffer.from(await Bun.file(join(folder, 'walk.webm')).bytes()).readUInt32BE(0)).toBe(0x1a45dfa3)
  // A tall narrow image whose rounded width stayed 16 while height shrunk is still reported as resized.
  expect(result(8).content[1].text).toContain('sent as PNG, 16 x 1568')
})

test('one that does not stop is no daemon that is gone', async () => {
  const place = mkdtempSync(join(tmpdir(), 'formshot-'))
  process.env.FORMSHOT_DIR = place
  const other = Bun.spawn([process.execPath, '-e', 'setInterval(() => {}, 1000)'])
  const socket = join(place, `${VERSION}.sock`)
  const server = Bun.serve({
    unix: socket,
    routes: {
      '/': () => Response.json({ name: 'formshot', version: VERSION, pid: other.pid }),
      '/stop': () => new Response('', { status: 500 }),
    },
  })
  try {
    // Also as a callback: what comes after the socket is not its matter.
    expect((await Promise.all([socket, socket].map(answering))).map((one) => one?.pid)).toEqual([other.pid, other.pid])
    await expect(stopDaemon()).rejects.toThrow(`process ${other.pid} still runs`)
    const { err, code } = await run('daemon', 'stop')
    expect([err.includes('did not stop'), code]).toEqual([true, 1])
    // It has not heard, but is gone all the same.
    const stopping = stopDaemon()
    other.kill()
    expect((await stopping)!.pid).toBe(other.pid)
  } finally {
    other.kill()
    await server.stop(true)
    process.env.FORMSHOT_DIR = folder
  }
})

test('the folder may be named from where one is', async () => {
  const place = mkdtempSync(join(tmpdir(), 'formshot-'))
  process.env.FORMSHOT_DIR = basename(place)
  const at = process.cwd()
  process.chdir(tmpdir())
  try {
    const { facts } = await askDaemon(readRequest({ ...SMALL, what: '<svg xmlns="http://www.w3.org/2000/svg"/>' }))
    expect(facts.kind).toBe('svg')
    expect(readdirSync(place)).toContain(`${VERSION}.sock`)
    expect((await stopDaemon())!.pid).not.toBe(process.pid)
  } finally {
    process.chdir(at)
    process.env.FORMSHOT_DIR = folder
  }
})

test('it leaves nothing behind, and one that was killed is replaced by one', async () => {
  const { pid } = (await stopDaemon())!
  expect(readdirSync(folder).filter((name) => name.includes('.sock'))).toEqual([])
  expect(() => process.kill(pid, 0)).toThrow()

  const child = Bun.spawn([process.execPath, CLI, 'daemon', 'run'], { env: process.env, stdout: 'ignore' })
  while (!(await answering())) await Bun.sleep(20)
  child.kill('SIGKILL')
  await child.exited
  expect(readdirSync(folder)).toContain(`${VERSION}.sock`)
  // The minutes without work after which it ends by itself.
  const started = await Promise.all([1, 2, 3].map(() => startDaemon({ idle: 0.05 })))
  const [next, ...others] = started.filter((one) => one !== undefined)
  expect(others).toEqual([])
  expect((await answering())!.pid).toBe(process.pid)
  await next!.ended
  expect(await answering()).toBeUndefined()
  // Aborting immediately during askDaemon does not wait for daemon startup.
  const stop = new AbortController()
  stop.abort(new Error('cancelled'))
  await expect(askDaemon(readRequest({ ...SMALL, what: person }), stop.signal)).rejects.toThrow('cancelled')
})
