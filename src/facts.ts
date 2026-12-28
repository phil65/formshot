/** The facts beside a picture, as an agent reads them. */
import type { Facts } from './types.js'

const time = (seconds: number) => (seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`)

function times({ seconds: { browser, bundle, build, pictures, total }, kept, pictures: list }: Facts): string {
  const parts = [
    browser !== undefined && `browser ${time(browser)}`,
    bundle !== undefined && `bundle ${time(bundle)}`,
    build !== undefined && `build ${time(build)}`,
    kept && 'scene was there',
    `${list.length === 1 ? 'picture' : `${list.length} pictures`} ${time(pictures)}`,
  ]
  return `${time(total)}: ${parts.filter(Boolean).join(', ')}`
}

/** Short: what matters for the next picture first, how it was drawn last. */
export function factsText(facts: Facts): string {
  const { kind, name, width, height, scene, warnings, pictures, console: lines, notes, renderer, browser, libs } = facts
  const one = pictures.length === 1
  const remarks = pictures.flatMap(({ label, says, missing }) => {
    const text = [...says, ...missing.map((line) => `MISSING ${line}`)].join('; ')
    return text ? [one ? text : `- ${label}: ${text}`] : []
  })
  const block = (title: string, list: string[]) =>
    list.length ? [`${title}:`, ...list.map((line) => `- ${line}`)] : []
  return [
    `${kind} "${name}", ${width} x ${height}${one ? '' : `, ${pictures.length} pictures`}`,
    ...scene,
    ...remarks,
    ...block('warnings', warnings),
    ...block('the page wrote', lines),
    ...notes.map((note) => `note: ${note}`),
    times(facts),
    `${renderer}; ${browser}; ${Object.entries(libs)
      .map((pair) => pair.join(' '))
      .join(', ')}`,
  ].join('\n')
}
