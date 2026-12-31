/** The result of `legibility.ts` at one look: a model a row, a font size a column, the darker the better. */

export interface Row {
  name: string
  /** Percent for each size: words, numbers and codes together, and accents on made-up words. */
  text: number[]
  accents: number[]
}

const [CELL, HIGH, NAMES, GAP, TOP, EDGE] = [42, 32, 92, 28, 116, 20]
const [INK, FAINT] = ['#191919', '#666666']
/** From so many percent on, this fill and this ink. One hue; the steps are finer where it matters, near 100. */
const STEPS: [least: number, fill: string, ink: string, says: string][] = [
  [100, '#0e3d7e', '#ffffff', '100'],
  [97, '#2370cd', '#ffffff', '97–99'],
  [90, '#6aabf1', INK, '90–96'],
  [75, '#9dc8f7', INK, '75–89'],
  [50, '#cce3fd', INK, '50–74'],
  [0, '#f2f2f2', FAINT, 'under 50'],
]
const stepOf = (value: number) => STEPS.find(([least]) => value >= least)!

const label = (x: number, y: number, text: string | number, more = '') =>
  `<text x="${x}" y="${y}" ${more}>${text}</text>`

export function chart(sizes: number[], rows: Row[], says: string): string {
  const block = sizes.length * CELL
  const width = EDGE * 2 + NAMES + block * 2 + GAP
  const height = TOP + rows.length * HIGH + 52
  const second = EDGE + NAMES + block + GAP
  const cells = (left: number, of: (row: Row) => number[]) =>
    rows.flatMap((row, y) =>
      of(row).map((value, x) => {
        const [, fill, ink] = stepOf(value)
        const [at, top] = [left + x * CELL, TOP + y * HIGH]
        return `<rect x="${at + 1}" y="${top + 1}" width="${CELL - 2}" height="${HIGH - 2}" rx="3" fill="${fill}"/>${label(at + CELL / 2, top + HIGH / 2 + 5, value, `text-anchor="middle" fill="${ink}"`)}`
      }),
    )
  const head = (left: number, title: string) => [
    label(left, TOP - 32, title, 'font-weight="600"'),
    ...sizes.map((size, x) =>
      label(left + (x + 0.5) * CELL, TOP - 10, `${size} px`, `text-anchor="middle" font-size="13" fill="${FAINT}"`),
    ),
  ]
  const foot = TOP + rows.length * HIGH + 20
  const legend = STEPS.flatMap(([, fill, , step], at) => {
    const x = EDGE + NAMES + at * 92
    return [
      `<rect x="${x + 1}" y="${foot}" width="16" height="16" rx="3" fill="${fill}"/>`,
      label(x + 23, foot + 13, step, `font-size="13" fill="${FAINT}"`),
    ]
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, 'Segoe UI', 'Liberation Sans', Arial, sans-serif" font-size="14" fill="${INK}">
<title>Of 100 words, how many each model copies without a mistake, by font size</title>
<rect width="${width}" height="${height}" fill="#ffffff"/>
${[
  label(
    EDGE,
    32,
    'Of 100 words in a picture, how many a model copies without a single mistake',
    'font-size="18" font-weight="600"',
  ),
  label(EDGE, 52, says, `font-size="13" fill="${FAINT}"`),
  ...head(EDGE + NAMES, 'Words, numbers and codes'),
  ...head(second, 'Accents on made-up words'),
  ...rows.map(({ name }, y) => label(EDGE, TOP + y * HIGH + HIGH / 2 + 5, name)),
  ...cells(EDGE + NAMES, ({ text }) => text),
  ...cells(second, ({ accents }) => accents),
  ...legend,
].join('\n')}
</svg>
`
}
