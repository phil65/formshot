/** What needs no browser: the queue, what an MCP client is sent, and how it gets there. */
import { expect, test } from 'bun:test'
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { forModel } from '../src/for-model.js'
import { handleRequest, startMcpServer } from '../src/mcp.js'
import { Queue } from '../src/queue.js'
import { ROOT } from '../src/root.js'
import { KEPT, TemporaryClips } from '../src/temporary.js'

test('a job that is cancelled leaves the queue at once', async () => {
  const queue = new Queue(1)
  const { promise, resolve } = Promise.withResolvers<string>()
  const first = queue.run(() => promise)
  const stop = new AbortController()
  const second = queue.run(async () => 'never', stop.signal)
  const third = queue.run(async () => 'third')
  expect(queue.length).toBe(3)
  stop.abort(new Error('nobody waits'))
  await expect(second).rejects.toThrow('nobody waits')
  expect(queue.length).toBe(2)
  resolve('first')
  expect(await Promise.all([first, third])).toEqual(['first', 'third'])
  expect(queue.length).toBe(0)
})

/** A PNG that is noise in its lower `noise` lines. */
function picture(width: number, height: number, noise: number): Promise<Uint8Array> {
  const row = Math.ceil((width * 3) / 4) * 4
  const bmp = Buffer.alloc(54 + row * height)
  bmp.write('BM')
  bmp.writeUInt32LE(bmp.length, 2)
  for (const [at, value] of [
    [10, 54],
    [14, 40],
    [18, width],
    [22, height],
  ] as const)
    bmp.writeUInt32LE(value, at)
  for (const [at, value] of [
    [26, 1],
    [28, 24],
  ] as const)
    bmp.writeUInt16LE(value, at)
  for (let line = 0; line < noise; line++) crypto.getRandomValues(bmp.subarray(54 + line * row, 54 + line * row + row))
  return new Bun.Image(bmp).png().bytes()
}

test('a model gets a picture it can take: PNG when that is small, else JPEG', async () => {
  const size = { width: 1000, height: 600 }
  const plain = await picture(1000, 600, 0)
  expect(await forModel(plain, size, 1568)).toEqual({ bytes: plain, mimeType: 'image/png', ...size })
  expect(await forModel(plain, size, 500)).toMatchObject({ mimeType: 'image/png', width: 500, height: 300 })
  const full = await forModel(await picture(1000, 600, 600), size, 900)
  expect(full).toMatchObject({ mimeType: 'image/jpeg', width: 900, height: 540 })
  expect(await new Bun.Image(full.bytes).metadata()).toEqual({ width: 900, height: 540, format: 'jpeg' })
})

test('every request gets an answer, whatever its params are', async () => {
  const answers: { id: number; result?: unknown; error?: { code: number } }[] = []
  const ask = (id: number, params: unknown, method = 'ping') => JSON.stringify({ jsonrpc: '2.0', id, method, params })
  const args = { what: '{body: {build: man}}', longest: 'big' }
  const lines = [ask(1, null), ask(2, 'text'), ask(3, { name: 'take_picture', arguments: args }, 'tools/call')]
  await startMcpServer({
    input: new Response(lines.join('\n')).body!,
    write: async (line) => void answers.push(JSON.parse(line)),
  })
  const of = (id: number) => answers.find((one) => one.id === id)
  expect(of(1)!.result).toEqual({})
  expect(of(2)!.error!.code).toBe(-32602)
  expect(JSON.stringify(of(3)!.result)).toContain('longest is the long side in pixels')
})

test('the newest revision gets results that say how to read them, and a discovery that says how long it holds', async () => {
  const newest = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }
  const resultOf = async (method: string, params: Record<string, unknown>) =>
    (await handleRequest({ jsonrpc: '2.0', id: 1, method, params }))!.result as Record<string, unknown>
  // What the Rust SDK (Codex) requires of a discovery: without any of these three it drops the server without a word.
  expect(await resultOf('server/discover', newest)).toMatchObject({
    ...{ resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities: { tools: {} } },
    ...{ ttlMs: 0, cacheScope: 'private' },
  })
  expect((await resultOf('tools/list', newest)).resultType).toBe('complete')
  // The revisions that begin with initialize have no such field.
  expect(await resultOf('initialize', { protocolVersion: '2025-06-18' })).not.toHaveProperty('resultType')
  expect(await resultOf('tools/list', {})).not.toHaveProperty('resultType')
})

test('a large answer arrives whole, also when it is read slowly', async () => {
  const code = `const { say } = await import(${JSON.stringify(join(ROOT, 'src/output.ts'))})
    await say('x'.repeat(3_000_000)); process.exit(0)`
  const child = Bun.spawn([process.execPath, '-e', code], { stdout: 'pipe' })
  let bytes = 0
  for await (const chunk of child.stdout) {
    if (!bytes) await Bun.sleep(300)
    bytes += chunk.length
  }
  expect(bytes).toBe(3_000_000)
})

test('only the last temporary clips stay, each server has its own, and none when it ends', () => {
  const [clips, others] = [new TemporaryClips(), new TemporaryClips()]
  const made = (by: TemporaryClips) => {
    const path = by.next('webm')
    writeFileSync(path, '')
    return path
  }
  const other = made(others)
  const paths = Array.from({ length: KEPT + 2 }, () => made(clips))
  expect(paths.map((path) => existsSync(path))).toEqual(paths.map((_, i) => i >= 2))
  clips.remove()
  expect(paths.some((path) => existsSync(path)) || existsSync(dirname(paths[0]!))).toBe(false)
  expect(existsSync(other)).toBe(true)
  others.remove()
})

test('MCP server does not emit error responses after shutdown signal aborts', async () => {
  const answers: unknown[] = []
  const stop = new AbortController()
  const request = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'take_picture', arguments: { what: 'nothing.yaml' } },
  })
  stop.abort(new Error('shutdown'))
  await startMcpServer({
    input: new Response(`${request}\n`).body!,
    write: async (line) => void answers.push(JSON.parse(line)),
    signal: stop.signal,
  })
  expect(answers).toEqual([])
})

test('a server that is ended reads and writes no more', async () => {
  const lines: string[] = []
  const stop = new AbortController()
  let cancelled = false
  let feed!: ReadableStreamDefaultController<Uint8Array>
  const input = new ReadableStream<Uint8Array>({
    start: (controller) => void (feed = controller),
    cancel: () => void (cancelled = true),
  })
  const server = startMcpServer({ input, write: async (line) => void lines.push(line), signal: stop.signal })
  feed.enqueue(new TextEncoder().encode('junk\n'))
  while (!lines.length) await Bun.sleep(1)
  stop.abort(new Error('shutdown'))
  await server
  expect(input.locked).toBe(false)
  expect(cancelled).toBe(true)
  expect(lines).toHaveLength(1)
})
