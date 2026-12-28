/** The MCP server (`formshot mcp`): one tool, JSON-RPC 2.0 in lines over stdio. The daemon does the work. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { factsText } from './facts.js'
import { forModel, LONGEST, longestIn } from './for-model.js'
import { ROWS_GUIDE, VIEWS_GUIDE } from './guide.js'
import { say } from './output.js'
import { until } from './queue.js'
import { VERSION } from './root.js'
import { shoot } from './shoot.js'
import { messageOf, ShotError } from './shot-error.js'
import type { Request } from './types.js'

/** Stateless: the version travels with every request. */
const NEWEST = '2026-07-28'
/** Those that begin with `initialize`, the newest first. */
const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26']
const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
const META_SERVER = 'io.modelcontextprotocol/serverInfo'
const UNSUPPORTED_VERSION = -32022

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown> | null
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

type Block = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: 'image/png' | 'image/jpeg' }

export interface ToolResult {
  content: Block[]
  isError?: true
}

const words = { type: 'string' }
const number = (description: string) => ({ type: 'number', description })
const list = (description: string) => ({
  type: 'array',
  items: { anyOf: [words, { type: 'object' }] },
  description,
})

export const TOOL = {
  name: 'take_picture',
  description: `Draws a house (formhouse), people (formfolk) or a page of code (three.js or anything else) and gives the picture with what there is to say about it. Several views come as one sheet. A second look at the same input is quick.

${VIEWS_GUIDE}

${ROWS_GUIDE}`,
  inputSchema: {
    type: 'object',
    properties: {
      what: {
        description:
          'The path of a file (villa.house.json, anna.person.yaml, scene.ts), or the text itself: {body: {build: woman}}. A list for several people.',
        anyOf: [words, { type: 'object' }, { type: 'array', items: { anyOf: [words, { type: 'object' }] } }],
      },
      kind: {
        ...words,
        description:
          'house, person, page, or the file of a page entry of your own. Default: by the name and what is in it.',
      },
      views: list('The columns of the sheet: words, or objects.'),
      rows: {
        type: 'array',
        items: { type: 'object' },
        description: 'The rows of the sheet: what is different in each, {pose: sit}.',
      },
      options: { type: 'object', description: 'For the building: {body: coarse} grows people with fewer vertices.' },
      width: number('Of one picture, in pixels.'),
      height: number('Of one picture, in pixels.'),
      background: { ...words, description: 'A CSS colour behind people.' },
      labels: {
        type: 'boolean',
        description: 'What each picture shows, written under it. Default: with more than one.',
      },
      across: { type: 'boolean', description: 'The rows side by side, their views below each other.' },
      wrap: number('With across: so many side by side.'),
      lib: {
        ...words,
        description: 'A folder whose formhouse, formfolk and three are taken: a project, or a checkout.',
      },
      root: {
        ...words,
        description:
          "Files are read from the input's own folder only (for a text: the working folder); this allows a wider one that has it in it.",
      },
      software: { type: 'boolean', description: 'Without the graphics card: slower, the same picture on every run.' },
      timeout: number('Seconds it may take. Default 60.'),
      longest: number(
        `Pixels of the long side of the picture in the answer. Default ${LONGEST}: more than models look at helps nobody.`,
      ),
      save: { ...words, description: 'Also writes the picture to this path, as PNG and in full size.' },
    },
    required: ['what'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
} as const

const failed = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })

/** Never throws: what is wrong is an answer, too. */
export async function callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> {
  if (name !== TOOL.name) return failed(`There is no tool "${name}", only ${TOOL.name}.`)
  const { save, longest, ...request } = args
  try {
    if (save !== undefined && (typeof save !== 'string' || !save)) throw new ShotError('save is the path of a file.')
    const most = longestIn(longest)
    const { png, facts } = await shoot(request as unknown as Request, { daemon: true, ...(signal && { signal }) })
    const path = save === undefined ? undefined : resolve(save)
    if (path) {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, png)
    }
    const { bytes, mimeType, width, height } = await forModel(png, facts, most)
    const whole = width === facts.width && mimeType === 'image/png'
    const sent = `sent as ${mimeType === 'image/png' ? 'PNG' : 'JPEG'}, ${width} x ${height}`
    const file = path ? [`${path}${whole ? '' : ' has the whole picture, as PNG'}`] : []
    const text = [...file, factsText(facts), whole ? '' : `${sent}${path ? '' : '; save: PATH writes it whole'}`]
    return {
      content: [
        { type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType },
        { type: 'text', text: text.filter(Boolean).join('\n') },
      ],
    }
  } catch (error) {
    return failed(messageOf(error))
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Null: a notification, which has no answer. */
export async function handleRequest(
  { id, method, params: given }: JsonRpcRequest,
  signal?: AbortSignal,
): Promise<JsonRpcResponse | null> {
  if (id === undefined) return null
  const answer = (result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result })
  const wrong = (code: number, message: string, data?: unknown): JsonRpcResponse => ({
    ...{ jsonrpc: '2.0', id },
    error: { code, message, ...(data !== undefined && { data }) },
  })
  // Some clients write null for none.
  const params = given ?? {}
  if (!isRecord(params)) return wrong(-32602, 'params has to be an object')
  const asked = isRecord(params._meta) ? params._meta[META_VERSION] : undefined
  if (typeof asked === 'string' && ![NEWEST, ...OLDER].includes(asked)) {
    return wrong(UNSUPPORTED_VERSION, 'Unsupported protocol version', {
      supported: [NEWEST, ...OLDER],
      requested: asked,
    })
  }
  const server = { name: 'formshot', version: VERSION }
  switch (method) {
    case 'server/discover':
      return answer({ supportedVersions: [NEWEST], capabilities: { tools: {} }, _meta: { [META_SERVER]: server } })
    case 'initialize': {
      const version = String(params.protocolVersion)
      return answer({
        protocolVersion: OLDER.includes(version) ? version : OLDER[0],
        capabilities: { tools: {} },
        serverInfo: server,
      })
    }
    case 'ping':
      return answer({})
    case 'tools/list':
      return answer({ tools: [TOOL] })
    case 'tools/call':
      return answer(await callTool(String(params.name), isRecord(params.arguments) ? params.arguments : {}, signal))
    default:
      return wrong(-32601, `Method not found: ${method}`)
  }
}

export interface McpStreams {
  input?: ReadableStream<Uint8Array>
  /** Resolves when the line is gone. */
  write?: (line: string) => Promise<void>
  /** Ends the server and what it is drawing. */
  signal?: AbortSignal
}

/** Until the input ends. Requests are answered side by side; one that is cancelled is not answered. */
export async function startMcpServer({
  input = Bun.stdin.stream(),
  write = say,
  signal = new AbortController().signal,
}: McpStreams = {}): Promise<void> {
  const running = new Map<unknown, AbortController>()
  const send = (response: JsonRpcResponse) => write(`${JSON.stringify(response)}\n`)
  const wrong = (id: JsonRpcResponse['id'], code: number, message: string) =>
    send({ jsonrpc: '2.0', id, error: { code, message } })

  const take = async (line: string): Promise<void> => {
    let request: unknown
    try {
      request = JSON.parse(line)
    } catch {
      return wrong(null, -32700, 'Parse error')
    }
    if (!isRecord(request) || typeof request.method !== 'string') return wrong(null, -32600, 'Invalid Request')
    if (request.method === 'notifications/cancelled') {
      return running.get(isRecord(request.params) ? request.params.requestId : undefined)?.abort()
    }
    const { id, ...asked } = request as unknown as JsonRpcRequest
    const stop = new AbortController()
    if (id !== undefined) running.set(id, stop)
    try {
      const response = await handleRequest({ ...asked, id }, AbortSignal.any([signal, stop.signal]))
      if (response && !stop.signal.aborted) await send(response)
    } catch (error) {
      if (id !== undefined) await wrong(id, -32603, messageOf(error))
    } finally {
      running.delete(id)
    }
  }

  const answers = new Set<Promise<void>>()
  const begin = (line: string) => {
    if (!line.trim()) return
    const answer = take(line).finally(() => answers.delete(answer))
    answers.add(answer)
  }
  const read = async () => {
    let rest = ''
    const decoder = new TextDecoder()
    for await (const chunk of input) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop()!
      lines.forEach(begin)
    }
    begin(rest)
  }
  await until(signal, read()).catch((error: unknown) => {
    if (!signal.aborted) throw error
  })
  await Promise.all(answers)
}
