#!/usr/bin/env bun
/**
 * How small may text in a picture be for a model to read it? Random text in several font sizes, drawn by formshot and read by
 * the models of three makers, through the MCP server `agentpool-mcp` (agentpool-rs) and the logins its agents have.
 *
 *   bun evals/legibility.ts                         # asks what was not asked yet, then the tables
 *   bun evals/legibility.ts --models haiku,neon --repeats 1
 *   bun evals/legibility.ts --report                # only the tables
 *   bun evals/legibility.ts --report --chart docs/legibility.svg
 *
 * Pictures and answers are kept in out/legibility/. What was found: docs/legibility.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { readRequest, Studio } from '../src/index.js'
import { chart } from './legibility-chart.js'
import {
  add,
  COLUMNS,
  type Count,
  dice,
  KINDS,
  type Kind,
  nothing,
  parts,
  type Rows,
  rowsFor,
  score,
} from './legibility-text.js'

const SIZES = [5, 6, 7, 8, 9, 10, 12, 14, 18, 24]
const [WIDTH, HEIGHT] = [1024, 768]
/** Prompts to one model. */
const AT_ONCE = 2

interface Model {
  agent: string
  options: Record<string, string>
  meta?: Record<string, unknown>
}
const claude = (model: string): Model => ({
  agent: 'claude-code-official-typescript-acp',
  options: { model, effort: 'medium' },
  meta: { claudeCode: { options: { tools: [], settingSources: [] } } },
})
const codex = (model: string): Model => ({
  agent: 'codex',
  options: { model, reasoning_effort: 'medium', mode: 'read-only' },
})
const gemini = (model: string): Model => ({ agent: 'gemini', options: { model, thought_level: 'medium' } })
const MODELS: Record<string, Model> = {
  haiku: claude('haiku'),
  sonnet: claude('sonnet'),
  opus: claude('opus'),
  terra: codex('gpt-6.1-terra'),
  sol: codex('gpt-6.2-sol'),
  astra: codex('gpt-6.3-astra'),
  hydrogen: gemini('gemini-4-hydrogen'),
  helium: gemini('gemini-helium'),
  neon: gemini('gemini-4-neon'),
}

const { values: given } = parseArgs({
  options: {
    models: { type: 'string', default: Object.keys(MODELS).join(',') },
    repeats: { type: 'string', default: '4' },
    font: { type: 'string', default: 'Liberation Sans' },
    report: { type: 'boolean', default: false },
    chart: { type: 'string' },
  },
})
const models = given.models.split(',')
const unknown = models.filter((one) => !MODELS[one])
if (unknown.length) throw new Error(`No model ${unknown.join(', ')}. There are: ${Object.keys(MODELS).join(', ')}.`)
const repeats = Array.from({ length: Number(given.repeats) }, (_, at) => at + 1)
const PROMPT = `Copy the text in the ${SIZES.length} attached pictures, letter by letter. Each has a few rows of ${COLUMNS} words, set in one small font size. They are random: real words of several languages, numbers, codes and made-up words, so don't correct anything. Accents and capitals count.
Write a ? for each letter you can't make out, rather than a guess.
Use no tools: only look at the pictures as they are.
Answer with nothing but the text: for each picture, in their order, a line "## 1" (its number), then its rows, the words with a space between them.`

// Other sizes or another prompt are another measurement, with a folder of its own.
const version = Bun.hash.crc32(JSON.stringify([SIZES, PROMPT])).toString(16)
const folder = resolve(
  import.meta.dir,
  '../out/legibility',
  `${given.font.replaceAll(' ', '-').toLowerCase()}-${version}`,
)
// Where the agents work: nothing in it.
const empty = join(folder, 'empty')
mkdirSync(empty, { recursive: true })

interface Page {
  size: number
  rows: Rows
  file: string
}
/** The pictures of one repeat, the sizes in another order each time. */
function pagesOf(repeat: number): Page[] {
  const next = dice(repeat)
  const order = SIZES.map((size) => ({ size, at: next() })).toSorted((a, b) => a.at - b.at)
  return order.map(({ size }) => ({
    size,
    rows: rowsFor(repeat * 1000 + size),
    // The name says neither the size nor the text.
    file: join(folder, `picture-${repeat}-${order.findIndex((one) => one.size === size) + 1}.png`),
  }))
}

function svgOf({ size, rows }: Page): string {
  const text = rows.flatMap((row, y) =>
    row.map(
      ({ text: word }, x) => `<text x="${40 + x * size * 9}" y="${60 + Math.round(y * size * 1.6)}">${word}</text>`,
    ),
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="${given.font}" font-size="${size}" fill="#222">${text.join('')}</svg>`
}

async function draw(): Promise<void> {
  const missing = repeats.flatMap(pagesOf).filter(({ file }) => !existsSync(file))
  if (!missing.length) return
  const studio = new Studio()
  try {
    for (const page of missing)
      writeFileSync(page.file, (await studio.shoot(readRequest({ what: svgOf(page), kind: 'svg' }))).png)
  } finally {
    await studio.close()
  }
}

/** The program that agentpool runs: one prompt, and which tools the agent has used for it all the same. */
const PROGRAM = `const {text, session, usage} = await ask(args)
const tools = []
for (let one; (one = await event("tool_call_ended", it => it.session === session, {timeout: 300})); ) tools.push(one.title)
return {text, tools, usage}`

interface Answer {
  text: string
  tools: string[]
  usage?: unknown
}

interface Result {
  content?: { text: string }[]
  isError?: boolean
}
interface Reply {
  result?: Result
  error?: { message: string }
}

/** `agentpool-mcp` on stdio: JSON-RPC in lines. */
class Agentpool {
  private readonly waiting = new Map<number, (message: Reply) => void>()
  private readonly process = Bun.spawn(['agentpool-mcp'], { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' })
  private last = 0

  private send(message: Record<string, unknown>): void {
    this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    this.process.stdin.flush()
  }

  private async call(method: string, params: Record<string, unknown>): Promise<Result> {
    const id = ++this.last
    const { promise, resolve: done } = Promise.withResolvers<Reply>()
    this.waiting.set(id, done)
    this.send({ id, method, params })
    const { result, error } = await promise
    if (error) throw new Error(error.message)
    return result ?? {}
  }

  private async listen(): Promise<void> {
    let rest = ''
    for await (const chunk of this.process.stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()!
      for (const message of lines.filter(Boolean).map((line) => JSON.parse(line))) {
        if (message.method) continue
        this.waiting.get(message.id)?.(message)
        this.waiting.delete(message.id)
      }
    }
    for (const done of this.waiting.values()) done({ error: { message: 'agentpool-mcp has ended.' } })
  }

  async open(): Promise<void> {
    void this.listen()
    const clientInfo = { name: 'formshot-legibility', version: '1' }
    await this.call('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo })
    this.send({ method: 'notifications/initialized' })
  }

  async ask({ agent, options, meta }: Model, files: string[]): Promise<Answer> {
    const args = { agent, options, meta, files, prompt: PROMPT, cwd: empty }
    const result = await this.call('tools/call', { name: 'run_script', arguments: { code: PROGRAM, cwd: empty, args } })
    const text = result.content?.[0]?.text ?? ''
    if (result.isError) throw new Error(text)
    return JSON.parse(text)
  }

  close(): void {
    this.process.kill()
  }
}

const answerFile = (model: string, repeat: number) => join(folder, `answer-${model}-${repeat}.json`)

async function askOne(agentpool: Agentpool, model: string, repeat: number): Promise<void> {
  const began = Date.now()
  try {
    const files = pagesOf(repeat).map(({ file }) => file)
    const answer = await agentpool.ask(MODELS[model]!, files)
    writeFileSync(answerFile(model, repeat), JSON.stringify(answer, null, 2))
    const tools = answer.tools.length ? `, with tools: ${answer.tools.join(', ')}` : ''
    console.error(`${model} ${repeat}: ${Math.round((Date.now() - began) / 1000)} s${tools}`)
  } catch (error) {
    console.error(`${model} ${repeat}: ${error instanceof Error ? error.message : error}`)
  }
}

/** The models side by side. */
async function askAll(): Promise<void> {
  const jobs = repeats
    .flatMap((repeat) => models.map((model) => ({ model, repeat })))
    .filter(({ model, repeat }) => !existsSync(answerFile(model, repeat)))
  if (!jobs.length) return
  const agentpool = new Agentpool()
  await agentpool.open()
  const next = async (mine: typeof jobs): Promise<void> => {
    for (let job = mine.shift(); job; job = mine.shift()) await askOne(agentpool, job.model, job.repeat)
  }
  const queues = Object.values(Object.groupBy(jobs, ({ model }) => model)).map((mine) => mine!)
  await Promise.all(queues.flatMap((mine) => Array.from({ length: AT_ONCE }, () => next(mine))))
  agentpool.close()
}

type Cells = Map<number, Record<Kind, Count>>

function cellsOf(model: string): { cells: Cells; answers: number; left: string[] } {
  const cells: Cells = new Map(
    SIZES.map((size) => [size, Object.fromEntries(KINDS.map((kind) => [kind, nothing()])) as Record<Kind, Count>]),
  )
  const left: string[] = []
  let answers = 0
  for (const repeat of repeats) {
    if (!existsSync(answerFile(model, repeat))) continue
    const { text, tools } = JSON.parse(readFileSync(answerFile(model, repeat), 'utf8')) as Answer
    if (tools.length) {
      left.push(`${model} ${repeat}: used ${tools.join(', ')}`)
      continue
    }
    answers++
    const read = parts(text, SIZES.length)
    pagesOf(repeat).forEach(({ size, rows }, at) => {
      if (read[at] === undefined) left.push(`${model} ${repeat}: nothing about the picture with ${size} px`)
      const counts = score(rows, read[at] ?? '')
      for (const kind of KINDS) add(cells.get(size)![kind], counts[kind])
    })
  }
  return { cells, answers, left }
}

/** The smallest size from which on, up to the largest, all is well. */
function from(cells: Cells, well: (counts: Record<Kind, Count>) => boolean): string {
  const bad = SIZES.findLastIndex((size) => !well(cells.get(size)!))
  return bad === SIZES.length - 1 ? `> ${SIZES.at(-1)}` : `${SIZES[bad + 1]}`
}

const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`
const percent = (part: number, whole: number) => (whole ? `${Math.floor((100 * part) / whole)}` : '-')

/** Whole percents, rounded down: 100 is without any mistake. */
const exact = (counts: Count) => (counts.tokens ? Math.floor((100 * counts.exact) / counts.tokens) : 0)
const total = (cells: Cells) =>
  [...cells.values()].reduce((sum, { words, numbers, codes }) => sum + words.exact + numbers.exact + codes.exact, 0)

function report(): void {
  const all = models
    .map((model) => {
      const found = cellsOf(model)
      const kinds = SIZES.map((size) => found.cells.get(size)!)
      const text = kinds.map(({ words, numbers, codes }) => exact([words, numbers, codes].reduce(add, nothing())))
      return { model, ...found, text, accents: kinds.map(({ accents }) => exact(accents)) }
    })
    .filter(({ answers }) => answers)
    .toSorted((a, b) => total(b.cells) - total(a.cells))
  const sized = SIZES.map((size) => `${size} px`)
  for (const [title, of] of [
    ['Words, numbers and codes copied without a mistake (%), the best model first', 'text'],
    ['The same for accents on made-up words', 'accents'],
  ] as const) {
    console.log(`${title}\n\n${line(['model', ...sized])}\n${line(['---', ...sized.map(() => '---:')])}`)
    console.log(`${all.map((one) => line([one.model, ...one[of]])).join('\n')}\n`)
  }
  if (given.chart) {
    const rows = all.map(({ model, text, accents }) => ({
      name: `${model[0]!.toUpperCase()}${model.slice(1)}`,
      text,
      accents,
    }))
    const says = `By font size, as the picture arrives. ${given.font}, dark on white`
    writeFileSync(given.chart, chart(SIZES, rows, says))
  }
  const table = (title: string, value: (counts: Record<Kind, Count>) => string) => {
    console.log(
      `\n${title}\n\n${line(['model', ...SIZES.map((size) => `${size} px`)])}\n${line(['---', ...SIZES.map(() => '---:')])}`,
    )
    for (const { model, cells } of all) console.log(line([model, ...SIZES.map((size) => value(cells.get(size)!))]))
  }
  const heads = ['model', 'answers', 'words: the word is clear', ...KINDS.map((kind) => `${kind}: exact`)]
  console.log(
    `Smallest font size (px) from which on at least 97 % of the words are right\n\n${line(heads)}\n${line(heads.map(() => '---'))}`,
  )
  for (const { model, answers, cells } of all) {
    const well = (kind: Kind, key: 'exact' | 'bare') =>
      from(cells, (counts) => counts[kind][key] / counts[kind].tokens >= 0.97)
    console.log(line([model, answers, well('words', 'bare'), ...KINDS.map((kind) => well(kind, 'exact'))]))
  }
  table('Words clear but for accents and capitals (%)', ({ words }) => percent(words.bare, words.tokens))
  for (const kind of KINDS) table(`Exact, ${kind} (%)`, (counts) => percent(counts[kind].exact, counts[kind].tokens))
  table('Letters right, all kinds (%)', (counts) => {
    const sum = KINDS.reduce((to, kind) => add(to, counts[kind]), nothing())
    return percent(sum.lettersRight, sum.letters)
  })
  table('Of the wrong ones, how many the model marked with ? or left out (marked / wrong)', (counts) => {
    const sum = KINDS.reduce((to, kind) => add(to, counts[kind]), nothing())
    return `${sum.admitted} / ${sum.tokens - sum.exact}`
  })
  const left = all.flatMap((one) => one.left)
  if (left.length) console.log(`\nLeft out or missing:\n${left.map((one) => `- ${one}`).join('\n')}`)
}

if (!given.report) {
  await draw()
  await askAll()
}
report()
