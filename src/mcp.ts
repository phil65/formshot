/** The MCP server (`formshot mcp`): one tool, JSON-RPC 2.0 in lines over stdio. The daemon does the work. */
import { factsText } from './facts.js'
import { clipWished, filmFirst } from './film.js'
import { forModel, LONGEST, longestIn } from './for-model.js'
import { CLIP_GUIDE, FILM_GUIDE, PIECE_GUIDE, ROWS_GUIDE, SCENERY_GUIDE, SVG_GUIDE, VIEWS_GUIDE } from './guide.js'
import { say } from './output.js'
import { until } from './queue.js'
import { VERSION } from './root.js'
import { shoot } from './shoot.js'
import { messageOf, ShotError } from './shot-error.js'
import { KEPT, TemporaryClips } from './temporary.js'
import type { Request } from './types.js'
import { clipFor, write, type Written } from './video.js'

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
  description: `Draws a house, a piece of furniture or a whole village or city (formhouse), people (formfolk), an SVG that may move, or a page of code (three.js or anything else) and gives the picture with what there is to say about it. Several views come as one sheet. A second look at the same input is quick.

${VIEWS_GUIDE}

${PIECE_GUIDE}

${SCENERY_GUIDE}

${ROWS_GUIDE}

${CLIP_GUIDE}

${SVG_GUIDE}

${FILM_GUIDE}`,
  inputSchema: {
    type: 'object',
    properties: {
      what: {
        description:
          'The path of a file (villa.house.json, chair.prop.ts, old.scenery.yaml, anna.person.yaml, arch.svg, scene.ts), or the text itself: {body: {build: woman}}, <svg …>. A list for several people. A film that says what it shows can stand here, too.',
        anyOf: [words, { type: 'object' }, { type: 'array', items: { anyOf: [words, { type: 'object' }] } }],
      },
      kind: {
        ...words,
        description:
          'house, piece, scenery, person, svg, formmotion, page, or the file of a page entry of your own. Default: by the name and what is in it.',
      },
      film: {
        description:
          'Of a house: the path of a film (tour.film.yaml), its data or its keys, or the name of one that the house keeps. With rows: [{at: 4.5}] a picture of that second.',
        anyOf: [words, { type: 'object' }, { type: 'array', items: {} }],
      },
      views: list('The columns of the sheet: words, or objects.'),
      rows: {
        type: 'array',
        items: { type: 'object' },
        description: 'The rows of the sheet: what is different in each, {pose: sit}.',
      },
      clip: {
        type: 'object',
        description: 'A video of these seconds instead of a picture, and its stills as the picture.',
        properties: {
          from: number('Second. Default 0.'),
          to: number('Second. Default for what knows its end (a film, an SVG that moves): that.'),
          fps: number('Frames a second. Default 24, or those a clip of formmotion was made for.'),
          format: {
            type: 'string',
            enum: ['mp4', 'webm'],
            description: 'Without save, whose name says it. Default: mp4, where the browser can write it.',
          },
        },
      },
      options: {
        type: 'object',
        description:
          'For the building: those of a piece ({width: 1.2}), or {body: coarse} for people with fewer vertices.',
      },
      width: number('Of one picture, in pixels. An SVG has its own size, and with one side the other follows.'),
      height: number('Of one picture, in pixels.'),
      background: { ...words, description: 'A CSS colour behind people, or an SVG that is clear in places.' },
      over: {
        ...words,
        description:
          'The path of a drawing (PNG, JPEG, WebP, GIF), or of a part of it (sheet.png@left,top,right,bottom), that each picture is laid over at one scale: cyan is only in the drawing, red only in the picture, and the text says how far they agree. Both need a plain background.',
      },
      labels: {
        type: 'boolean',
        description: 'What each picture shows, written under it. Default: with more than one.',
      },
      across: { type: 'boolean', description: 'The rows side by side, their views below each other.' },
      wrap: number('So many side by side: the rows with across, or the views when there is one row.'),
      lib: {
        ...words,
        description:
          'A folder whose formhouse, formfolk, three and formmotion are taken: a project, or a checkout, whose sources are used as they are, without a build.',
      },
      root: {
        ...words,
        description:
          "Files are read from the input's own folder only (for a text: the working folder); this allows a wider one that has it in it.",
      },
      rootAs: {
        ...words,
        description: 'What the files call that folder, like /files: names in them that begin so are looked up there.',
      },
      software: { type: 'boolean', description: 'Without the graphics card: slower, the same picture on every run.' },
      timeout: number(
        'Seconds it may take. Default 60, and for a clip one more for each frame, or ten for a film in software.',
      ),
      longest: number(
        `Pixels of the long side of the picture in the answer. Default ${LONGEST}: more than models look at helps nobody.`,
      ),
      save: {
        ...words,
        description: `Also writes the picture to this path, as PNG and in full size; for a clip the video, .mp4 or .webm. Without it a video is a temporary file that the text names: only the last ${KEPT} stay, and none when this server ends.`,
      },
    },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
} as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const failed = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })

function filesText(files: Written | undefined, whole: boolean): string[] {
  if (!files) return []
  const { path, stills } = files
  if (stills) return [`${path} is the video`, `${stills} has its stills`]
  return [whole ? path : `${path} has the whole picture, as PNG`]
}

/** Of those who call the tool without a server: until this process ends. */
const ownClips = new TemporaryClips()

/** Never throws: what is wrong is an answer, too. */
export async function callTool(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  clips = ownClips,
): Promise<ToolResult> {
  if (name !== TOOL.name) return failed(`There is no tool "${name}", only ${TOOL.name}.`)
  const { save, longest, ...given } = args
  try {
    if (save !== undefined && (typeof save !== 'string' || !save)) throw new ShotError('save is the path of a file.')
    const most = longestIn(longest)
    const request = filmFirst(given as Request)
    const wished = clipWished(request)
    const clip = isRecord(wished) || !wished ? clipFor(save, wished) : wished
    const shot = await shoot({ ...request, ...(clip && { clip }) }, { daemon: true, ...(signal && { signal }) })
    // Whoever has cancelled doesn't expect files any more.
    signal?.throwIfAborted()
    const { png, facts } = shot
    const to = save ?? (facts.clip && clips.next(facts.clip.format))
    const files = to === undefined ? undefined : write(to, shot)
    const { bytes, mimeType, width, height } = await forModel(png, facts, most)
    const whole = width === facts.width && height === facts.height && mimeType === 'image/png'
    const sent = whole ? '' : `sent as ${mimeType === 'image/png' ? 'PNG' : 'JPEG'}, ${width} x ${height}`
    const text = [
      ...filesText(files, whole),
      files?.stills && save === undefined ? 'Both are temporary: save: PATH.mp4 keeps them.' : '',
      factsText(facts),
      sent && !files ? `${sent}; save: PATH writes it whole` : sent,
    ]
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

/** Null: a notification, which has no answer. */
export async function handleRequest(
  { id, method, params: given }: JsonRpcRequest,
  signal?: AbortSignal,
  clips?: TemporaryClips,
): Promise<JsonRpcResponse | null> {
  if (id === undefined) return null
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
  // In the newest revision every result says how it is to be read. Clients that check (Codex, through the Rust SDK)
  // drop a server whose discovery lacks that, or how long it holds and for whom, without a word.
  const newest = asked === NEWEST || method === 'server/discover'
  const answer = (result: object): JsonRpcResponse => ({
    ...{ jsonrpc: '2.0', id },
    result: newest ? { resultType: 'complete', ...result } : result,
  })
  const server = { name: 'formshot', version: VERSION }
  switch (method) {
    case 'server/discover':
      return answer({
        ...{ supportedVersions: [NEWEST], capabilities: { tools: {} } },
        ...{ ttlMs: 0, cacheScope: 'private', _meta: { [META_SERVER]: server } },
      })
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
      return answer(
        await callTool(String(params.name), isRecord(params.arguments) ? params.arguments : {}, signal, clips),
      )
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
  const clips = new TemporaryClips()
  const send = async (response: JsonRpcResponse) => {
    if (!signal.aborted) await write(`${JSON.stringify(response)}\n`)
  }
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
      const response = await handleRequest({ ...asked, id }, AbortSignal.any([signal, stop.signal]), clips)
      if (response && !stop.signal.aborted) await send(response)
    } catch (error) {
      if (id !== undefined && !stop.signal.aborted) await wrong(id, -32603, messageOf(error))
    } finally {
      running.delete(id)
    }
  }

  const answers = new Set<Promise<void>>()
  const begin = (line: string) => {
    if (signal.aborted || !line.trim()) return
    const answer = take(line).finally(() => answers.delete(answer))
    answers.add(answer)
  }
  const reader = input.getReader()
  const read = async () => {
    let rest = ''
    const decoder = new TextDecoder()
    for (let { value, done } = await reader.read(); !done; { value, done } = await reader.read()) {
      const lines = (rest + decoder.decode(value, { stream: true })).split('\n')
      rest = lines.pop()!
      lines.forEach(begin)
    }
    begin(rest)
  }
  try {
    await until(signal, read())
  } catch (error) {
    if (!signal.aborted) throw error
  } finally {
    // Nobody reads on: whoever writes to it hears of that.
    if (signal.aborted) reader.cancel(signal.reason).catch(() => {})
    reader.releaseLock()
    await Promise.all(answers)
    clips.remove()
  }
}
