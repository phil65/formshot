/** What stands in the pictures of `legibility.ts`, and how an answer is counted. No agent and no browser in here. */

export const KINDS = ['words', 'numbers', 'codes', 'accents'] as const
export type Kind = (typeof KINDS)[number]

export interface Token {
  kind: Kind
  text: string
}
/** The rows of one picture, all tokens of a row of one kind. */
export type Rows = Token[][]

export const COLUMNS = 4
const ROWS_OF_A_KIND = 3

// Real words, half of them with accents, in no order that makes sense: a word helps to read its letters, a sentence does not.
const WORDS = `Fenster Schlüssel Straße Gemüse Löffel Türrahmen Bäckerei größer Flügel Geländer Werkzeug Händler
kitchen window thirteen borrowed garden weather machine february thought quarter bridge naïve
château fenêtre théâtre garçon hôpital élève forêt déjà maïs août voiture leçon
mañana corazón niño jamón árbol pingüino ventana camión sábado señal
źródło książka żółty łąka świeży dziękuję příliš kůň žluťoučký čeština řeka město`.split(/\s+/)
// Without I, l and O: in many fonts nobody can tell them from others.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789'
const CONSONANTS = 'bcdfghkmnprstvz'
const ACCENTED = 'áàâäãåéèêëěíìîïóòôöõőúùûüűůý'

/** Numbers from 0 to 1, the same ones for the same seed (mulberry32). */
export function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
}

export function rowsFor(seed: number): Rows {
  const next = dice(seed)
  const below = (count: number) => Math.floor(next() * count)
  const one = (from: string | string[]) => from[below(from.length)]!
  const many = (count: number, make: () => string) => Array.from({ length: count }, make).join('')
  const make: Record<Kind, () => string> = {
    words: () => one(WORDS),
    numbers: () => `${1 + below(99)},${many(3, () => one('0123456789'))}.${many(2, () => one('0123456789'))}`,
    codes: () => many(8, () => one(LETTERS)),
    accents: () => many(4, () => one(CONSONANTS) + one(ACCENTED)),
  }
  const rows = KINDS.flatMap((kind) =>
    Array.from({ length: ROWS_OF_A_KIND }, () => Array.from({ length: COLUMNS }, () => ({ kind, text: make[kind]() }))),
  )
  for (let last = rows.length - 1; last > 0; last--) {
    const other = below(last + 1)
    ;[rows[last], rows[other]] = [rows[other]!, rows[last]!]
  }
  return rows
}

/** Fewest letters to change, add or drop. */
export function distance(from: string, to: string): number {
  const [a, b] = [[...from], [...to]]
  let row = b.map((_, at) => at + 1)
  row.unshift(0)
  a.forEach((letter, i) => {
    const next = [i + 1]
    b.forEach((other, j) => next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (letter === other ? 0 : 1))))
    row = next
  })
  return row.at(-1)!
}

export const bare = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').toLowerCase()

/** Which word of the answer belongs to which of the picture: one that was left out must not shift all after it. */
function pairs(truth: string[], read: string[]): string[] {
  const cost = (a: string, b: string) => distance(bare(a), bare(b)) / Math.max(a.length, b.length)
  const least = Array.from({ length: truth.length + 1 }, () => new Array<number>(read.length + 1).fill(0))
  const best = (i: number, j: number) => {
    const both = i && j ? least[i - 1]![j - 1]! + cost(truth[i - 1]!, read[j - 1]!) : Infinity
    const [missing, extra] = [i ? least[i - 1]![j]! + 0.7 : Infinity, j ? least[i]![j - 1]! + 0.7 : Infinity]
    return { both, missing, extra, least: Math.min(both, missing, extra) }
  }
  for (let i = 0; i <= truth.length; i++)
    for (let j = 0; j <= read.length; j++) if (i || j) least[i]![j] = best(i, j).least
  const found = truth.map(() => '')
  let [i, j] = [truth.length, read.length]
  while (i || j) {
    const step = best(i, j)
    if (step.both === step.least) found[--i] = read[--j]!
    else if (step.missing === step.least) i--
    else j--
  }
  return found
}

export interface Count {
  tokens: number
  /** Every letter, accent and capital right. */
  exact: number
  /** Right but for accents and capitals. */
  bare: number
  /** Wrong, and with a `?` for what could not be read (or left out): the reader knows. */
  admitted: number
  letters: number
  lettersRight: number
}
export const nothing = (): Count => ({ tokens: 0, exact: 0, bare: 0, admitted: 0, letters: 0, lettersRight: 0 })

export function add(to: Count, more: Count): Count {
  for (const key of Object.keys(to) as (keyof Count)[]) to[key] += more[key]
  return to
}

export function score(rows: Rows, answer: string): Record<Kind, Count> {
  const truth = rows.flat()
  const read = pairs(
    truth.map(({ text }) => text),
    answer.normalize('NFC').split(/\s+/).filter(Boolean),
  )
  const counts = Object.fromEntries(KINDS.map((kind) => [kind, nothing()])) as Record<Kind, Count>
  truth.forEach(({ kind, text }, at) => {
    const [word, length] = [read[at]!, [...text].length]
    const exact = word === text
    add(counts[kind], {
      tokens: 1,
      exact: Number(exact),
      bare: Number(bare(word) === bare(text)),
      admitted: Number(!exact && (!word || word.includes('?'))),
      letters: length,
      lettersRight: Math.max(0, length - distance(text, word)),
    })
  })
  return counts
}

/** An answer has `## 3` over what stands in the third picture. */
export function parts(answer: string, count: number): (string | undefined)[] {
  const found: (string | undefined)[] = Array.from({ length: count }, () => undefined)
  let at = -1
  for (const line of answer.split('\n')) {
    const heading = /^#+\s*(\d+)\s*$/.exec(line.trim())
    if (heading) at = Number(heading[1]) - 1
    else if (at >= 0 && at < count) found[at] = `${found[at] ?? ''}${line}\n`
  }
  return found
}
